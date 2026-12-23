"""What a page tells machines: JSON-LD, microdata types, robots directives and its links. No I/O,
standard library only. The HTML is untrusted: broken markup is counted, never raised."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urldefrag, urljoin, urlsplit

MAX_ITEMS = 500
MAX_DEPTH = 20


@dataclass
class PageMarkup:
    json_ld: list[dict[str, Any]] = field(default_factory=list)
    broken_json_ld: int = 0
    microdata_types: list[str] = field(default_factory=list)
    directives: set[str] = field(default_factory=set)
    links: list[tuple[str, str]] = field(default_factory=list)  # (href, words)


class _Markup(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.found = PageMarkup()
        self._json: list[str] | None = None
        self._link: tuple[str, list[str]] | None = None

    def handle_starttag(self, tag, attrs):
        values = {k: v or "" for k, v in attrs}
        if tag == "script" and values.get("type", "").split(";")[0].strip().lower() == "application/ld+json":
            self._json = []
        elif tag == "meta" and values.get("name", "").strip().lower() == "robots":
            self.found.directives |= split_directives(values.get("content", ""))
        elif tag == "a" and values.get("href"):
            self._link = (values["href"], [])
        if values.get("itemtype"):
            self.found.microdata_types += [t.rstrip("/").rsplit("/", 1)[-1] for t in values["itemtype"].split()]

    def handle_endtag(self, tag):
        if tag == "script" and self._json is not None:
            self._read_json("".join(self._json))
            self._json = None
        elif tag == "a" and self._link is not None:
            self.found.links.append((self._link[0], " ".join(" ".join(self._link[1]).split())))
            self._link = None

    def handle_data(self, data):
        if self._json is not None:
            self._json.append(data)
        elif self._link is not None:
            self._link[1].append(data)

    def _read_json(self, source: str) -> None:
        try:
            data = json.loads(source)
        except (ValueError, RecursionError):
            self.found.broken_json_ld += 1
            return
        for item in _objects(data):
            if len(self.found.json_ld) >= MAX_ITEMS:
                return
            self.found.json_ld.append(item)


def _objects(data: Any, depth: int = 0) -> Iterator[dict[str, Any]]:
    """Every object that has a type, however it is nested (@graph, lists, a business inside a site)."""
    if depth > MAX_DEPTH:
        return
    if isinstance(data, dict):
        if "@type" in data:
            yield data
        for value in data.values():
            yield from _objects(value, depth + 1)
    elif isinstance(data, list):
        for value in data:
            yield from _objects(value, depth + 1)


def split_directives(content: str) -> set[str]:
    return {" ".join(d.split()).replace(": ", ":") for d in content.lower().split(",") if d.strip()}


def header_directives(headers: Mapping[str, str]) -> set[str]:
    """X-Robots-Tag rules that apply to every crawler. One written for a single crawler
    ("googlebot: noindex") is left out, so a rule for one is never reported as a rule for all."""
    value = next((v for k, v in headers.items() if k.lower() == "x-robots-tag"), "")
    known = ("max-snippet:", "max-image-preview:", "max-video-preview:", "unavailable_after:")
    directives = split_directives(value)
    if any(":" in d and not d.startswith(known) for d in directives):
        return set()  # rules after "googlebot:" belong to it, and the order is lost here
    return directives


def read_markup(html: str) -> PageMarkup:
    parser = _Markup()
    parser.feed(html)
    parser.close()
    return parser.found


_WANTED = ("contact", "about", "location", "visit", "find-us", "store", "hours", "संपर्क", "पत्ता", "पता", "आमच्याबद्दल", "हमारे बारे")


def detail_links(markup: PageMarkup, base_url: str, limit: int) -> list[str]:
    """Links on the same host to pages that usually hold the address and opening hours."""
    host = urlsplit(base_url).netloc.lower()
    out: list[str] = []
    for href, words in markup.links:
        try:
            url = urldefrag(urljoin(base_url, href.strip()))[0]
            parts = urlsplit(url)
        except ValueError:
            continue
        if parts.scheme not in ("http", "https") or parts.netloc.lower() != host or url.rstrip("/") == base_url.rstrip("/"):
            continue
        if any(w in f"{parts.path} {words}".lower() for w in _WANTED) and url not in out:
            out.append(url)
    return out[:limit]
