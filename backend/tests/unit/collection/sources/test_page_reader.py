"""Offline: `resolve` hands out addresses and `dial` sends every allowed one to a local server."""

import datetime
import gzip
import ssl
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpcore
import pytest

from app.collection.sources.page_reader import (
    PageReader,
    is_public_address,
    robots_allows,
)

PUBLIC = "93.184.216.34"


class _Dial(httpcore.SyncBackend):
    def __init__(self, port):
        self.port = port
        self.dialled = []

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        self.dialled.append((host, port))
        return super().connect_tcp("127.0.0.1", self.port, timeout=timeout)


@pytest.fixture
def site():
    """`routes` maps "host/path" to (status, headers, body) or a callable taking the handler."""
    routes = {}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            answer = routes.get(self.headers["Host"] + self.path, (404, {}, b""))
            if callable(answer):
                return answer(self)
            status, headers, body = answer
            self.send_response(status)
            for k, v in {"Content-Type": "text/html", "Content-Length": str(len(body)), **headers}.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    server.routes = routes
    server.dial = _Dial(server.server_port)
    yield server
    server.shutdown()
    server.server_close()


def reader(site, addresses=None, **kw):
    table = addresses or {}
    return PageReader(resolve=lambda host, port: table.get(host, [PUBLIC]), dial=site.dial, **kw)


@pytest.mark.parametrize("address", [
    "127.0.0.1", "10.0.0.5", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
    "255.255.255.255", "::1", "::", "fe80::1", "fe80::1%eth0", "fc00::1", "ff0e::1", "::ffff:127.0.0.1",
    "::ffff:10.0.0.1", "::7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "not-an-ip",
])
def test_non_public_addresses_are_refused(address):
    assert not is_public_address(address)


@pytest.mark.parametrize("address", [PUBLIC, "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"])
def test_public_addresses_are_allowed(address):
    assert is_public_address(address)


def test_reads_a_page_from_the_checked_address(site):
    site.routes["shop.example/a?x=1"] = (200, {}, "<p>वडा पाव</p>".encode())
    page = reader(site).read("http://shop.example/a?x=1#part")
    assert (page.status, page.http_status, page.html) == ("ok", 200, "<p>वडा पाव</p>")
    assert set(site.dial.dialled) == {(PUBLIC, 80)}


@pytest.mark.parametrize("addresses", [["10.0.0.5"], [PUBLIC, "127.0.0.1"], []])
def test_one_private_address_blocks_the_host(site, addresses):
    assert reader(site, {"evil.example": addresses}).read("http://evil.example/").status == "blocked"
    assert site.dial.dialled == []


def test_a_name_that_turns_private_later_is_blocked(site):
    site.routes["flip.example/robots.txt"] = (404, {}, b"")
    answers = iter([[PUBLIC], ["127.0.0.1"]])
    page = PageReader(resolve=lambda h, p: next(answers), dial=site.dial).read("http://flip.example/")
    assert page.status == "blocked"
    assert len(site.dial.dialled) == 1  # robots.txt only


def test_redirect_to_a_private_address_is_blocked(site):
    site.routes["a.example/"] = (302, {"Location": "http://inside.example/admin"}, b"")
    page = reader(site, {"inside.example": ["192.168.0.1"]}).read("http://a.example/")
    assert (page.status, page.html) == ("blocked", "")


@pytest.mark.parametrize("url", [
    "ftp://a.example/", "file:///etc/passwd", "http://user:pw@a.example/", "http://a.example:8080/", "http://", "nonsense",
    "http://a.example:99999/",
])
def test_unacceptable_urls_never_connect(site, url):
    assert reader(site).read(url).status == "blocked"
    assert site.dial.dialled == []


def test_a_literal_private_address_is_blocked():
    for url in ("http://127.0.0.1/", "http://[::1]/", "http://2130706433/", "http://169.254.169.254/latest/meta-data/"):
        assert PageReader(dial=_Dial(1)).read(url).status == "blocked", url


def test_redirects_are_followed_and_recorded(site):
    site.routes["a.example/"] = (301, {"Location": "http://www.a.example/home"}, b"")
    site.routes["www.a.example/home"] = (200, {}, b"hi")
    page = reader(site).read("http://a.example/")
    assert (page.status, page.final_url, page.redirects) == ("ok", "http://www.a.example/home", ("http://www.a.example/home",))


def test_redirect_loop_fails(site):
    site.routes["a.example/"] = (302, {"Location": "/"}, b"")
    page = reader(site).read("http://a.example/")
    assert page.status == "failed"
    assert len(page.redirects) == 5


def test_not_found_is_failed_with_its_status(site):
    page = reader(site).read("http://a.example/missing")
    assert (page.status, page.http_status) == ("failed", 404)


def test_non_text_page_is_unsupported(site):
    site.routes["a.example/x.pdf"] = (200, {"Content-Type": "application/pdf"}, b"%PDF")
    assert reader(site).read("http://a.example/x.pdf").status == "unsupported"


def test_size_cap_applies_to_the_unpacked_body(site):
    bomb = gzip.compress(b"a" * 5_000_000)
    site.routes["a.example/"] = (200, {"Content-Encoding": "gzip"}, bomb)
    page = reader(site, max_bytes=1000).read("http://a.example/")
    assert page.truncated and len(page.html) == 1000


def test_damaged_gzip_fails(site):
    site.routes["a.example/"] = (200, {"Content-Encoding": "gzip"}, b"not gzip")
    assert reader(site).read("http://a.example/").status == "failed"


def test_deadline_bounds_a_server_that_drips_bytes(site):
    def drip(handler):
        handler.wfile.write(b"HTTP/1.1 200 OK\r\n")
        for _ in range(100):
            time.sleep(0.05)
            try:
                handler.wfile.write(b"X-A: b\r\n")
                handler.wfile.flush()
            except OSError:
                return

    site.routes["a.example/"] = drip
    start = time.monotonic()
    assert reader(site, deadline=0.5).read("http://a.example/").status == "failed"
    assert time.monotonic() - start < 2


def test_robots_refusal_is_its_own_status(site):
    site.routes["a.example/robots.txt"] = (200, {}, b"User-agent: *\nDisallow: /private")
    site.routes["a.example/private/x"] = (200, {}, b"secret")
    r = reader(site)
    assert r.read("http://a.example/private/x").status == "robots"
    assert r.robots("http://a.example/anything").text.startswith("User-agent")


def test_robots_server_error_means_stay_out(site):
    site.routes["a.example/robots.txt"] = (503, {}, b"")
    site.routes["a.example/"] = (200, {}, b"hi")
    assert reader(site).read("http://a.example/").status == "robots"


@pytest.mark.parametrize(("text", "path", "allowed"), [
    ("", "/a", True),
    ("User-agent: *\nDisallow: /", "/a", False),
    ("User-agent: *\nDisallow:", "/a", True),
    ("User-agent: *\nDisallow: /a\nAllow: /a/b", "/a/b/c", True),
    ("User-agent: *\nDisallow: /a\nAllow: /a", "/a", True),
    ("User-agent: *\nDisallow: /\n\nUser-agent: BrandLensBot\nDisallow: /x", "/a", True),
    ("User-agent: other\nUser-agent: brandlensbot\nDisallow: /a", "/a", False),
    ("User-agent: other\nDisallow: /", "/a", True),
    ("User-agent: *\nDisallow: /*.php$", "/a/b.php", False),
    ("User-agent: *\nDisallow: /*.php$", "/a/b.php?x=1", True),
    ("User-agent: *\nDisallow: /*/edit", "/page/edit/1", False),
    ("User-agent: *\nDisallow: /a$", "/ab", True),
    ("User-agent: *\nDisallow: /a # note", "/a", False),
])
def test_robots_rules(text, path, allowed):
    assert robots_allows(text, path) is allowed


def _certificate(tmp_path, host):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, host)])
    now = datetime.datetime.now(datetime.UTC)
    cert = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(1).not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(host)]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    path = tmp_path / "cert.pem"
    path.write_bytes(
        cert.public_bytes(serialization.Encoding.PEM)
        + key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    return path


def test_tls_certificate_is_checked_against_the_host_name(site, tmp_path):
    pem = _certificate(tmp_path, "good.example")
    server_context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_context.load_cert_chain(pem)
    site.socket = server_context.wrap_socket(site.socket, server_side=True)
    site.routes["good.example/"] = (200, {}, b"hi")
    site.routes["bad.example/"] = (200, {}, b"hi")
    trusting = ssl.create_default_context(cafile=str(pem))
    assert reader(site, ssl_context=trusting).read("https://good.example/").status == "ok"
    # Wrong name on the certificate: robots.txt can't be fetched either, so the site is off limits.
    assert reader(site, ssl_context=trusting).read("https://bad.example/").status != "ok"
    assert reader(site).read("https://good.example/").status != "ok"  # not a trusted issuer
