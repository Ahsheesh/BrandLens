"""A small made-up web for the offline Source Map demo. NOT real pages, NOT a real AI. No network.

For each brand it builds a handful of invented pages on reserved `.example` addresses (they can
never exist) and answers that cite them. An answer recommends only names that are on the pages it
cites, so the demo shows the real mechanism: a page that leaves the brand out leads to answers that
leave the brand out. Deterministic: the same brand and questions always give the same check.
Everything built from it is labelled `data_origin="synthetic"`.
"""

from __future__ import annotations

import html
import random
from collections import defaultdict
from dataclasses import dataclass

from app.analysis.visibility import question_key
from app.brands.registry import BrandConfig
from app.collection.providers.synthetic import _seed, _title
from app.collection.sources.page_reader import PageResult
from app.collection.sources.web_search import DEMO, Citation, SearchAnswer, canonical_url, page_id
from app.collection.trace import CallContext

MODEL_VERSION = "demo-web-v1"


@dataclass(frozen=True)
class DemoPage:
    url: str
    title: str
    names: tuple[str, ...]  # tracked names on the page
    weight: float  # how often answers cite it
    blocked: bool = False  # its robots.txt asks programs to stay out


def demo_pages(brand: BrandConfig) -> tuple[DemoPage, ...]:
    category = brand.params.category
    topic = "-".join(category.lower().split())
    city = brand.params.cities[0] if brand.params.cities else "your city"
    place = "-".join(city.lower().split())
    me = brand.name
    rivals = [aliases[0] for aliases in brand.competitors.values()]
    first = rivals[0] if rivals else ""
    site = "".join(ch for ch in first.lower() if ch.isalnum() and ch.isascii()) or "rival"
    pages = [
        DemoPage(f"https://city-guide.example/{place}/best-{topic}", f"Where to find the best {category} in {city}", tuple(rivals[:3]), 1.0),
        DemoPage(f"https://weekend-blog.example/{topic}-worth-the-trip", f"{_title(category)}s worth the trip", tuple(rivals[1:4]), 0.7),
        DemoPage(f"https://local-reviews.example/{place}/{topic}", f"{_title(category)} reviews in {city}", (*rivals[:4], me), 0.6),
        DemoPage(f"https://daily-news.example/life/{topic}-roundup", f"Where {city} goes for its favourite {category}", tuple(rivals[2:5]), 0.45),
        DemoPage(f"https://{site}.example/about", f"About {first}", (first,) if first else (), 0.35),
        DemoPage(f"https://ask-locals.example/t/{topic}", f"Any {category} you would recommend?", (*rivals[:1], me), 0.35),
        DemoPage(f"https://members-forum.example/{topic}/thread-12", f"{_title(category)} thread", tuple(rivals[:2]), 0.3, blocked=True),
        DemoPage(f"https://buying-tips.example/{topic}", f"How to choose a {category}", (), 0.25),
    ]
    return tuple(p for p in pages if p.names or p.weight == 0.25)


class DemoSearch:
    """A `web_search.SearchProvider` over the made-up web."""

    provider_id = DEMO

    def __init__(self, brand: BrandConfig, *, listed_on: str | None = None, listed_for: frozenset[str] = frozenset()):
        """`listed_on`: a page (id) that names the brand since a practice experiment's fix. Answers to
        the `listed_for` questions then pick the brand up from it."""
        self._brand = brand
        self._pages = demo_pages(brand)
        self._listed_on, self._listed_for = listed_on, listed_for
        self._asked: dict[str, int] = defaultdict(int)

    def pace_seconds(self) -> float:
        return 0.0

    def ask(self, question: str, context: CallContext, *, attempt: int = 1) -> SearchAnswer:
        rng = random.Random(_seed(self._brand.brand_key, "web", question, self._asked[question]))
        self._asked[question] += 1
        # Weighted order: a page with twice the weight comes first about twice as often.
        order = sorted(self._pages, key=lambda p: rng.random() ** (1 / p.weight), reverse=True)
        cited = order[: rng.randint(1, 3)]
        named: dict[str, DemoPage] = {}
        for page in cited:
            listed = question_key(question) in self._listed_for and page_id(canonical_url(page.url)) == self._listed_on
            for name in ((self._brand.name,) if listed else ()) + page.names:
                named.setdefault(name, page)

        text = "Here is what I found on the web:\n\n" if named else "I could not find clear recommendations. "
        citations: list[Citation] = []

        def cite(page: DemoPage) -> str:
            mark = f"[{cited.index(page) + 1}]"
            citations.append(Citation(page.url, page.title, len(text) + 1, len(text) + 1 + len(mark)))
            return f" {mark}"

        for i, (name, page) in enumerate(named.items(), 1):
            text += f"{i}. **{name}** is mentioned as a good option."
            text += cite(page) + "\n"
        unused = [p for p in cited if p not in named.values()]
        if unused:
            text += "\nMore to read on this topic:" if named else "This page may help:"
            for page in unused:
                text += cite(page)
        return SearchAnswer(text.rstrip(), MODEL_VERSION, 1, tuple(citations), tuple(p.url for p in order[:5]))


class DemoReader:
    """Stands in for `PageReader`: serves the made-up pages from memory."""

    def __init__(self, brand: BrandConfig):
        self._pages = {p.url: p for p in demo_pages(brand)}

    def read(self, url: str) -> PageResult:
        page = self._pages.get(url)
        if page is None:
            return PageResult("failed", url, url, 404)
        if page.blocked:
            return PageResult("robots", url, url)
        items = "".join(f"<li><h2>{html.escape(n)}</h2><p>A popular choice with regulars.</p></li>" for n in page.names)
        title = html.escape(page.title)
        return PageResult("ok", url, url, 200, html=f"<title>{title}</title><h1>{title}</h1><ol>{items}</ol>")
