"""One website check: can AI crawlers read the shop's own site, and are its business details there for
a machine to read (docs/METRICS_v2.md §16)? No AI is asked. The rules are in `app.analysis.website`;
the reading is here, through the guarded page reader, which also refuses private addresses.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Protocol
from urllib.parse import urlsplit

from app import tracing
from app.analysis import website
from app.brands import facts as facts_store
from app.brands.registry import SELF_ENTITY_ID, get_brand
from app.collection.sources.demo_site import DEMO_HOST_SUFFIX, DemoSite
from app.collection.sources.page_markup import detail_links, header_directives, read_markup
from app.collection.sources.page_reader import PageReader, PageResult, RobotsFile
from app.collection.sources.page_text import visible_text
from app.pipeline.asking import ProgressFn
from app.querysets import languages
from app.tracking.check_store import website_store

MAX_EXTRA_PAGES = 3
_NOT_AN_ADDRESS = "Enter the address of a website, such as www.example.com"


class _Reader(Protocol):
    def read(self, url: str) -> PageResult: ...

    def robots(self, url: str) -> RobotsFile: ...


def clean_address(url: str) -> list[str]:
    """The addresses to try, in order. ValueError with a message safe to show. A shop often gives its
    address without https://, and some small sites still have no secure version."""
    url = url.strip()
    typed = "://" in url
    options = [url] if typed else [f"https://{url}", f"http://{url}"]
    try:
        parts = urlsplit(options[0])
        host = parts.hostname or ""
        _ = parts.port  # raises for a port that isn't a number
    except ValueError:
        raise ValueError(_NOT_AN_ADDRESS) from None
    if parts.scheme not in ("http", "https") or "." not in host or any(c.isspace() for c in url) or "@" in parts.netloc:
        raise ValueError(_NOT_AN_ADDRESS)
    return options


def _target(url: str) -> str:
    parts = urlsplit(url)
    return (parts.path or "/") + (f"?{parts.query}" if parts.query else "")


def _page(result: PageResult) -> tuple[website.Page, list[str]]:
    markup = read_markup(result.html)
    title, text = visible_text(result.html)
    page = website.Page(
        url=result.final_url,
        text=text if title in text else f"{title}\n{text}",
        markup=tuple(markup.json_ld),
        broken_markup=markup.broken_json_ld,
        microdata_types=tuple(markup.microdata_types),
        directives=frozenset(markup.directives | header_directives(result.headers)),
        truncated=result.truncated,
    )
    return page, detail_links(markup, result.final_url, MAX_EXTRA_PAGES)


@tracing.traced("check.website")
def run_website_check(
    brand_key: str, *, url: str | None = None, on_progress: ProgressFn | None = None, reader: _Reader | None = None
) -> dict:
    """Read, save and return one check. `url` None checks the made-up practice site. KeyError for an
    unknown brand, ValueError for something that is not a web address. A site that can't be read is a
    finding, not an error."""
    brand = get_brand(brand_key)
    demo = url is None
    if demo:
        reader = reader or DemoSite(brand)
        options = [f"https://{brand_key.replace('_', '-')}{DEMO_HOST_SUFFIX}/"]
    else:
        options = clean_address(url)
        reader = reader or PageReader()
    progress = on_progress or (lambda *_: None)
    total = 2 + MAX_EXTRA_PAGES

    progress("Reading the first page", 0, total)
    home = reader.read(options[0])
    if home.status == "failed" and home.http_status is None and len(options) > 1:
        second = reader.read(options[1])
        home = second if second.status != "failed" or second.http_status is not None else home
    progress("Reading robots.txt", 1, total)
    robots = reader.robots(home.final_url)

    pages: list[website.Page] = []
    read = [{"url": home.final_url, "status": home.status, "http_status": home.http_status}]
    if home.status == "ok":
        first, links = _page(home)
        pages.append(first)
        for i, link in enumerate(links):
            progress("Reading the contact and about pages", 2 + i, total)
            result = reader.read(link)
            read.append({"url": result.final_url, "status": result.status, "http_status": result.http_status})
            # A link can redirect to another site; only this one is being checked.
            same_site = urlsplit(result.final_url).hostname == urlsplit(home.final_url).hostname
            if result.status == "ok" and same_site and result.final_url not in {p.url for p in pages}:
                pages.append(_page(result)[0])

    known = robots.state in ("found", "missing")
    allowed = {c.token: robots.allows(_target(home.final_url), c.token.lower()) for c in website.CRAWLERS} if known else None
    with tracing.span("analysis.website"):
        findings = website.check_site(
            read_status=home.status, http_status=home.http_status, final_url=home.final_url, crawlers=allowed, pages=pages,
            facts=facts_store.for_check(brand), alias_table=languages.alias_table(brand), self_id=SELF_ENTITY_ID,
        )
    record = {
        "check_id": f"web-{uuid.uuid4().hex[:12]}",
        "brand_key": brand_key,
        "created_at": datetime.now(UTC).isoformat(),
        "data_origin": "synthetic" if demo else "live",
        "method_version": website.METHOD_VERSION,
        "url": options[0] if demo else url.strip(),
        "final_url": home.final_url,
        "robots_state": robots.state,
        "crawlers": [
            {"token": c.token, "owner": c.owner, "purpose": c.purpose, "allowed": allowed[c.token] if allowed else None}
            for c in website.CRAWLERS
        ],
        "pages": read,
        "findings": findings,
    }
    progress("Saving", total, total)
    website_store.save(record, [])
    return record
