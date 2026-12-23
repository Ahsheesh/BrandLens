"""Fetches one public web page safely, for the Source Map and the website check.

The URLs come from AI answers and from users, so they are untrusted: a page (or a redirect, or a
DNS record) could point at this server's own network. The guard therefore sits at connection
time, not on the URL: `_GuardedBackend` resolves the host once, refuses it if *any* address it
returned is not public, and dials exactly the address it checked. The URL keeps its host name, so
TLS certificates are still verified against it.

Also: http/https on ports 80/443 only, no login in the URL, at most MAX_REDIRECTS redirects (each
one checked again), one deadline for the whole read (it also bounds a server that drips bytes), a
size cap on the *unpacked* body, and robots.txt (RFC 9309) for every address on the way.
No proxy settings are read, because a proxy would do the DNS lookup out of our sight.

Known limit: the operating system's DNS lookup can't be interrupted, so a slow one can overrun
the deadline; the read then fails as soon as the lookup returns.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import ssl
import time
import zlib
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

import httpcore
import httpx

USER_AGENT = "BrandLensBot/1.0"
ROBOTS_TOKEN = "brandlensbot"
MAX_REDIRECTS = 5
MAX_BYTES = 2_000_000
ROBOTS_MAX_BYTES = 500_000  # RFC 9309 asks for at least 500 KiB
DEADLINE_SECONDS = 20.0
_PORTS = {"http": 80, "https": 443}
_TEXT_TYPES = ("text/html", "application/xhtml+xml", "text/plain")

ReadStatus = Literal["ok", "robots", "blocked", "unsupported", "failed"]
Resolver = Callable[[str, int], list[str]]

# `is_global` is True for these although they can reach private or non-unicast addresses.
_REFUSED_V6 = tuple(ipaddress.ip_network(n) for n in ("64:ff9b::/96", "64:ff9b:1::/48", "::/96", "2002::/16", "2001::/32"))


class BlockedAddress(Exception):
    """The URL, or an address its host resolves to, is not one we may connect to."""


class _Unreadable(Exception):
    """The site answered in a way we can't use. The message is ours, never the site's."""


def is_public_address(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    mapped = getattr(ip, "ipv4_mapped", None)
    if mapped is not None:
        ip = mapped
    if not ip.is_global or ip.is_multicast:
        return False
    return ip.version == 4 or not any(ip in net for net in _REFUSED_V6)


def system_resolver(host: str, port: int) -> list[str]:
    return list(dict.fromkeys(str(i[4][0]) for i in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)))


class _DeadlineStream(httpcore.NetworkStream):
    """Caps every socket operation at the time left, so a drip-feeding server can't hold us."""

    def __init__(self, stream: httpcore.NetworkStream, remaining: Callable[[], float]):
        self._stream = stream
        self._remaining = remaining

    def _cap(self, timeout: float | None) -> float:
        left = self._remaining()
        return left if timeout is None else min(timeout, left)

    def read(self, max_bytes: int, timeout: float | None = None) -> bytes:
        return self._stream.read(max_bytes, self._cap(timeout))

    def write(self, buffer: bytes, timeout: float | None = None) -> None:
        self._stream.write(buffer, self._cap(timeout))

    def close(self) -> None:
        self._stream.close()

    def start_tls(
        self, ssl_context: ssl.SSLContext, server_hostname: str | None = None, timeout: float | None = None
    ) -> httpcore.NetworkStream:
        return _DeadlineStream(self._stream.start_tls(ssl_context, server_hostname, self._cap(timeout)), self._remaining)

    def get_extra_info(self, info: str):
        return self._stream.get_extra_info(info)


class _GuardedBackend(httpcore.NetworkBackend):
    def __init__(self, resolve: Resolver, dial: httpcore.NetworkBackend, remaining: Callable[[], float]):
        self._resolve = resolve
        self._dial = dial
        self._remaining = remaining

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if port not in _PORTS.values():
            raise BlockedAddress
        addresses = self._resolve(host, port)
        if not addresses or not all(is_public_address(a) for a in addresses):
            raise BlockedAddress
        error: Exception | None = None
        for address in addresses:
            left = self._remaining()
            try:
                stream = self._dial.connect_tcp(
                    address, port, timeout=left if timeout is None else min(timeout, left), socket_options=socket_options
                )
                return _DeadlineStream(stream, self._remaining)
            except (httpcore.ConnectError, httpcore.ConnectTimeout) as exc:
                error = exc
        raise error or httpcore.ConnectError("no address")

    def connect_unix_socket(self, path, timeout=None, socket_options=None):
        raise BlockedAddress

    def sleep(self, seconds: float) -> None:
        self._dial.sleep(seconds)


@dataclass(frozen=True)
class PageResult:
    """`status` says why there is no page: "robots" (the site asks bots to stay out), "blocked"
    (an address we refuse to contact), "unsupported" (not a text page) or "failed" (anything the
    site or network did). A non-200 page is "failed" with its `http_status` set."""

    status: ReadStatus
    url: str
    final_url: str
    http_status: int | None = None
    redirects: tuple[str, ...] = ()  # every address after the first, in order
    headers: dict[str, str] = field(default_factory=dict)
    html: str = ""  # as sent, before any script runs
    truncated: bool = False  # the body was longer than the cap


@dataclass(frozen=True)
class RobotsFile:
    """`state`: "found", "missing" (a 4xx: everything is allowed) or "unreachable" (nothing is)."""

    state: Literal["found", "missing", "unreachable", "blocked"]
    text: str = ""

    def allows(self, target: str, token: str = ROBOTS_TOKEN) -> bool:
        if self.state != "found":
            return self.state == "missing"
        return robots_allows(self.text, target, token)


def _rule_matches(pattern: str, target: str) -> bool:
    """RFC 9309 path match with * and a final $. Linear-time per piece: no regex backtracking,
    because the pattern is the site's."""
    anchored = pattern.endswith("$")
    pieces = (pattern[:-1] if anchored else pattern).split("*")
    if not target.startswith(pieces[0]):
        return False
    pos = len(pieces[0])
    if len(pieces) == 1:
        return not anchored or pos == len(target)
    for piece in pieces[1:-1]:
        found = target.find(piece, pos)
        if found < 0:
            return False
        pos = found + len(piece)
    last = pieces[-1]
    if anchored:
        return len(target) - len(last) >= pos and target.endswith(last)
    return target.find(last, pos) >= 0


def robots_allows(text: str, target: str, token: str = ROBOTS_TOKEN) -> bool:
    """RFC 9309: rules of every group naming us, else of every `*` group; longest match wins and
    Allow wins a tie. `target` is the path with its query."""
    groups: dict[str, list[tuple[bool, str]]] = {}
    agents: list[str] = []
    in_rules = False
    for line in text.lstrip("\ufeff").splitlines():
        key, sep, value = line.split("#", 1)[0].partition(":")
        if not sep:
            continue
        key, value = key.strip().lower(), value.strip()
        if key == "user-agent":
            if in_rules:
                agents, in_rules = [], False
            name = "*" if value.startswith("*") else (re.match(r"[a-z_-]*", value.lower()) or [""])[0]
            agents.append(name)
            groups.setdefault(name, [])
        elif key in ("allow", "disallow"):
            in_rules = True
            if value:
                for agent in agents:
                    groups[agent].append((key == "allow", value))
    rules = groups.get(token, groups.get("*", []))
    best = max(((len(p), allow) for allow, p in rules if _rule_matches(p, target)), default=None)
    return best is None or best[1]


class _Unpacker:
    """Undoes gzip/deflate without ever producing more than was asked for."""

    def __init__(self, encoding: str):
        encoding = encoding.strip().lower()
        if encoding in ("", "identity"):
            self._z = None
        elif encoding in ("gzip", "x-gzip"):
            self._z = zlib.decompressobj(16 + zlib.MAX_WBITS)
        elif encoding == "deflate":
            self._z = zlib.decompressobj()
        else:
            raise _Unreadable("unsupported encoding")

    def feed(self, data: bytes, room: int) -> bytes:
        if self._z is None:
            return data[:room]
        try:
            return self._z.decompress(data, room)
        except zlib.error as exc:
            raise _Unreadable("damaged body") from exc


@dataclass(frozen=True)
class _Raw:
    status: int
    headers: dict[str, str]
    body: bytes
    truncated: bool


def _parse(url: str) -> httpx.URL:
    try:
        u = httpx.URL(url)
    except (httpx.InvalidURL, TypeError, ValueError) as exc:
        raise BlockedAddress from exc
    if u.scheme not in _PORTS or not u.host or u.userinfo or (u.port or _PORTS[u.scheme]) not in _PORTS.values():
        raise BlockedAddress
    return u.copy_with(fragment=None)


def _origin(u: httpx.URL) -> str:
    return f"{u.scheme}://{u.netloc.decode('ascii')}"


def _decode(body: bytes, content_type: str) -> str:
    found = re.search(r"charset=[\"']?([\w-]+)", content_type, re.IGNORECASE)
    if found is None:
        head = body[:2048].decode("ascii", "replace")
        found = re.search(r"<meta[^>]{0,200}charset=[\"']?([\w-]+)", head, re.IGNORECASE)
    try:
        return body.decode(found[1] if found else "utf-8", "replace")
    except LookupError:
        return body.decode("utf-8", "replace")


class PageReader:
    """`resolve`, `dial` and `ssl_context` exist so both features can be tested offline; the
    address check always runs on what `resolve` returned. Remembers each site's robots.txt, so
    use one reader per check, not one for the life of the server."""

    def __init__(
        self,
        *,
        resolve: Resolver = system_resolver,
        dial: httpcore.NetworkBackend | None = None,
        ssl_context: ssl.SSLContext | None = None,
        deadline: float = DEADLINE_SECONDS,
        max_bytes: int = MAX_BYTES,
        clock: Callable[[], float] = time.monotonic,
    ):
        self._resolve = resolve
        self._dial = dial or httpcore.SyncBackend()
        self._ssl = ssl_context
        self._deadline = deadline
        self._max_bytes = max_bytes
        self._clock = clock
        self._robots: dict[str, RobotsFile] = {}

    def read(self, url: str) -> PageResult:
        """Never raises for anything the URL, the network or the site does."""
        ends = self._clock() + self._deadline
        chain: list[str] = []
        status: ReadStatus = "failed"
        raw: _Raw | None = None
        try:
            u = _parse(url)
            for _ in range(MAX_REDIRECTS + 1):
                chain.append(str(u))
                robots = self._robots_for(u, ends)
                if robots.state == "blocked":
                    raise BlockedAddress
                if not robots.allows(u.raw_path.decode("ascii")):
                    status = "robots"
                    break
                raw = self._get(u, ends, self._max_bytes)
                target = self._redirect(u, raw)
                if target is None:
                    content_type = raw.headers.get("content-type", "text/html")
                    if raw.status != 200:
                        break
                    if content_type.split(";")[0].strip().lower() not in _TEXT_TYPES:
                        status = "unsupported"
                        break
                    return PageResult(
                        "ok", url, str(u), raw.status, tuple(chain[1:]), raw.headers,
                        _decode(raw.body, content_type), raw.truncated,
                    )
                u, raw = target, None
        except BlockedAddress:
            status, raw = "blocked", None
        except (httpcore.TimeoutException, httpcore.NetworkError, httpcore.ProtocolError, OSError, UnicodeError, _Unreadable):
            raw = None
        return PageResult(
            status, url, chain[-1] if chain else url, raw.status if raw else None, tuple(chain[1:]),
            raw.headers if raw else {},
        )

    def robots(self, url: str) -> RobotsFile:
        """The site's robots.txt, for a URL anywhere on the site."""
        try:
            return self._robots_for(_parse(url), self._clock() + self._deadline)
        except BlockedAddress:
            return RobotsFile("blocked")

    def _robots_for(self, u: httpx.URL, ends: float) -> RobotsFile:
        origin = _origin(u)
        if origin not in self._robots:
            self._robots[origin] = self._fetch_robots(origin, ends)
        return self._robots[origin]

    def _fetch_robots(self, origin: str, ends: float) -> RobotsFile:
        try:
            u = _parse(f"{origin}/robots.txt")
            for _ in range(MAX_REDIRECTS + 1):
                raw = self._get(u, ends, ROBOTS_MAX_BYTES)
                target = self._redirect(u, raw)
                if target is None:
                    if raw.status == 200:
                        return RobotsFile("found", raw.body.decode("utf-8", "replace"))
                    return RobotsFile("missing" if 400 <= raw.status < 500 else "unreachable")
                u = target
            return RobotsFile("missing")  # RFC 9309 2.3.1.2: too many redirects counts as unavailable
        except BlockedAddress:
            return RobotsFile("blocked")
        except (httpcore.TimeoutException, httpcore.NetworkError, httpcore.ProtocolError, OSError, UnicodeError, _Unreadable):
            return RobotsFile("unreachable")

    @staticmethod
    def _redirect(u: httpx.URL, raw: _Raw) -> httpx.URL | None:
        location = raw.headers.get("location")
        if raw.status not in (301, 302, 303, 307, 308) or not location:
            return None
        try:
            return _parse(str(u.join(location)))
        except httpx.InvalidURL as exc:
            raise BlockedAddress from exc

    def _get(self, u: httpx.URL, ends: float, cap: int) -> _Raw:
        def remaining() -> float:
            left = ends - self._clock()
            if left <= 0:
                raise httpcore.ReadTimeout("deadline passed")
            return left

        backend = _GuardedBackend(self._resolve, self._dial, remaining)
        port = u.port or _PORTS[u.scheme]
        request = httpcore.Request(
            "GET",
            httpcore.URL(scheme=u.raw_scheme, host=u.raw_host, port=port, target=u.raw_path),
            headers=[(b"Host", u.netloc), (b"User-Agent", USER_AGENT.encode()), (b"Accept", b"text/html,text/plain;q=0.9"),
                     (b"Accept-Encoding", b"gzip, identity"), (b"Connection", b"close")],
        )
        with httpcore.ConnectionPool(ssl_context=self._ssl, network_backend=backend, retries=0) as pool:
            response = pool.handle_request(request)
            try:
                headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in response.headers}
                unpack = _Unpacker(headers.get("content-encoding", ""))
                body = bytearray()
                for chunk in response.iter_stream():
                    body += unpack.feed(chunk, cap + 1 - len(body))
                    if len(body) > cap:
                        break
                return _Raw(response.status, headers, bytes(body[:cap]), len(body) > cap)
            finally:
                response.close()
