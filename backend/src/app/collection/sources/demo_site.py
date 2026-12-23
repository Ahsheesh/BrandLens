"""A made-up website for the offline website check. NOT the shop's real site. No network: the address
is on `.example`, which can never exist. It has the problems the check looks for: robots.txt keeps
one AI search crawler and one training crawler out, and nothing marks up the business details."""

from __future__ import annotations

import html

from app.brands import facts
from app.brands.registry import BrandConfig
from app.collection.sources.page_reader import PageResult, RobotsFile

DEMO_HOST_SUFFIX = ".example"

_ROBOTS = "User-agent: GPTBot\nUser-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\n"


class DemoSite:
    def __init__(self, brand: BrandConfig):
        self._brand = brand

    def robots(self, url: str) -> RobotsFile:
        return RobotsFile("found", _ROBOTS)

    def read(self, url: str) -> PageResult:
        name, category = html.escape(self._brand.name), html.escape(self._brand.params.category)
        if url.endswith("/contact"):
            confirmed = facts.load(self._brand.brand_key)
            place = html.escape(confirmed["address"] or ", ".join(confirmed["areas"]) or "Ask us for directions")
            body = f"<h1>Contact {name}</h1><p>{place}</p><p>Call us before you visit.</p>"
        else:
            body = (
                f"<h1>{name}</h1><p>Welcome to {name}. We are a {category} run by the same family for years, and we look "
                "forward to seeing you. Our regulars come back every week, and new visitors are always welcome. "
                "Tell us what you need and we will help you find it.</p>"
                '<p>We take care over every order, big or small.</p><a href="/contact">Contact</a>'
            )
        return PageResult("ok", url, url, 200, html=f"<title>{name}</title>{body}")
