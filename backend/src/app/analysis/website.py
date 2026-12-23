"""Website check rules — pure, deterministic (docs/METRICS_v2.md §16).

Given what was read from a shop's own site, says whether AI crawlers may read it and whether its
business details can be read by a machine. Each finding is a fact about one reading at one time.
None is a score, and none says that a fix will make an AI recommend the business.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from app.analysis.mention_detector import find_spans
from app.analysis.types import EntityAlias

METHOD_VERSION = "website-check-v1"
MIN_WORDS = 40  # fewer than this in the page as sent: probably filled in by scripts afterwards

Status = Literal["ok", "problem", "warning", "info", "unknown"]


@dataclass(frozen=True)
class Crawler:
    token: str  # its robots.txt name
    owner: str
    purpose: Literal["search", "user", "grounding", "training"]


# From each company's own documentation, read 2026-12-22 (links in docs/METRICS_v2.md §16).
#   search     feeds the answers and links the assistant shows
#   user       opens a page because someone asked about it (OpenAI and Perplexity may ignore robots.txt)
#   grounding  Google-Extended: answers in the Gemini app, and training. No effect on Google Search
#   training   future models only: keeping it out does not hide the site from today's answers
CRAWLERS: tuple[Crawler, ...] = (
    Crawler("OAI-SearchBot", "OpenAI", "search"),
    Crawler("Claude-SearchBot", "Anthropic", "search"),
    Crawler("PerplexityBot", "Perplexity", "search"),
    Crawler("Googlebot", "Google", "search"),
    Crawler("Bingbot", "Microsoft", "search"),
    Crawler("ChatGPT-User", "OpenAI", "user"),
    Crawler("Claude-User", "Anthropic", "user"),
    Crawler("Perplexity-User", "Perplexity", "user"),
    Crawler("Google-Extended", "Google", "grounding"),
    Crawler("GPTBot", "OpenAI", "training"),
    Crawler("ClaudeBot", "Anthropic", "training"),
)

# schema.org LocalBusiness and the kinds of it a small shop is likely to use.
BUSINESS_TYPES = frozenset({
    "LocalBusiness", "Store", "Restaurant", "FoodEstablishment", "FastFoodRestaurant", "CafeOrCoffeeShop", "Bakery",
    "BarOrPub", "IceCreamShop", "Optician", "MedicalBusiness", "MedicalClinic", "Dentist", "Pharmacy", "Physician",
    "ClothingStore", "ElectronicsStore", "Florist", "FurnitureStore", "GroceryStore", "HardwareStore", "HobbyShop",
    "HomeGoodsStore", "JewelryStore", "BookStore", "ShoeStore", "SportingGoodsStore", "ToyStore", "ConvenienceStore",
    "DepartmentStore", "HealthAndBeautyBusiness", "BeautySalon", "HairSalon", "DaySpa", "NailSalon", "AutoRepair",
    "AutomotiveBusiness", "ProfessionalService", "HomeAndConstructionBusiness", "Electrician", "Plumber", "LodgingBusiness",
    "Hotel", "TravelAgency", "RealEstateAgent", "ExerciseGym", "SportsActivityLocation", "EntertainmentBusiness", "ChildCare",
})


@dataclass(frozen=True)
class Page:
    """One page of the site as its server sent it, before any script ran."""

    url: str
    text: str
    markup: tuple[Mapping, ...] = ()  # JSON-LD objects
    broken_markup: int = 0  # JSON-LD blocks that are not valid JSON
    microdata_types: tuple[str, ...] = ()
    directives: frozenset[str] = frozenset()  # robots meta tags and the X-Robots-Tag header, lowercase
    truncated: bool = False


def _finding(check: str, status: Status, **detail) -> dict:
    return {"check": check, "status": status, "detail": detail}


def _types(item: Mapping) -> set[str]:
    value = item.get("@type")
    names = value if isinstance(value, list) else [value]
    return {str(n).rsplit("/", 1)[-1].rsplit(":", 1)[-1] for n in names if n}


def business_items(pages: Sequence[Page]) -> list[Mapping]:
    return [i for p in pages for i in p.markup if _types(i) & BUSINESS_TYPES]


def _plain(text: object) -> str:
    """Letters, vowel signs and digits only, so punctuation and spacing never decide a match."""
    return " ".join(re.findall(r"[\w\u0900-\u0963\u0966-\u097f]+", str(text).casefold()))


def _contains(text: str, wanted: str) -> bool:
    return bool(wanted) and f" {wanted} " in f" {text} "


def _parts(values: Sequence[str]) -> list[str]:
    return [p for p in dict.fromkeys(map(_plain, values)) if len(p) >= 3 and not p.isdigit()]


def _has_place(facts: Mapping | None) -> bool:
    return bool(facts and (_parts(facts.get("areas", ())) or _parts(str(facts.get("address") or "").split(","))))


def _shows_place(text: str, facts: Mapping) -> bool:
    """A confirmed area, or at least half of the comma-separated pieces of the address (sites write
    one address many ways, but a page that only says "Mumbai" doesn't show it)."""
    text = _plain(text)
    pieces = _parts(str(facts.get("address") or "").split(","))
    return any(_contains(text, a) for a in _parts(facts.get("areas", ()))) or (
        bool(pieces) and 2 * sum(_contains(text, p) for p in pieces) >= len(pieces)
    )


def _clock_pattern(clock: str) -> str:
    """The ways "19:30" is commonly written: 19:30, 7:30 pm, 7.30pm, and "7 pm" for a full hour."""
    hour, minute = int(clock[:2]), clock[3:5]
    half, other = ("a", "p") if hour < 12 else ("p", "a")
    twelve = hour % 12 or 12
    minutes = f"[:.]{minute}" if minute != "00" else r"(?:[:.]00)?"
    return rf"(?<![\d:.])(?:0?{hour}[:.]{minute}(?!\d|\s*{other}\.?\s?m\b)|0?{twelve}{minutes}\s*{half}\.?\s?m\b)"


def _shows_hours(text: str, hours: Mapping) -> bool:
    return all(re.search(_clock_pattern(hours[k]), text, re.IGNORECASE) for k in ("open", "close"))


def _flat(value: object) -> str:
    """Every text inside a JSON-LD value, joined."""
    if isinstance(value, Mapping):
        return " ".join(_flat(v) for k, v in value.items() if k != "@type")
    if isinstance(value, (list, tuple)):
        return " ".join(map(_flat, value))
    return "" if value is None else str(value)


def _markup_hours(item: Mapping) -> set[tuple[str, str]]:
    spec = item.get("openingHoursSpecification")
    rows = spec if isinstance(spec, list) else [spec]
    pairs = {(str(r.get("opens"))[:5], str(r.get("closes"))[:5]) for r in rows if isinstance(r, Mapping) and r.get("opens")}
    pairs |= set(re.findall(r"(\d\d:\d\d)\s*-\s*(\d\d:\d\d)", _flat(item.get("openingHours"))))
    return pairs


def _markup_vs_facts(items: Sequence[Mapping], facts: Mapping | None, table: tuple[EntityAlias, ...], self_id: str) -> dict:
    compared, wrong = [], []

    def note(what: str, agrees: bool) -> None:
        compared.append(what)
        if not agrees:
            wrong.append(what)

    if any(i.get("name") for i in items):
        note("name", any(self_id in find_spans(_flat(i.get("name")), table) for i in items))
    if facts:
        located = [_flat([i.get("address"), i.get("areaServed")]) for i in items]
        if _has_place(facts) and any(located):
            note("address", any(_shows_place(text, facts) for text in located))
        hours, stated = facts.get("hours"), set().union(*map(_markup_hours, items))
        if hours and stated:
            note("hours", (hours["open"], hours["close"]) in stated)
    if not compared:
        return _finding("markup_facts", "unknown", reason="nothing_to_compare")
    return _finding("markup_facts", "problem" if wrong else "ok", compared=compared, wrong=wrong)


# Everything below needs the page itself, so a page we couldn't read leaves these unknown, not failed.
_PAGE_CHECKS = ("indexing", "text", "name", "address", "hours", "markup", "markup_facts", "faq")


def check_site(
    *,
    read_status: str,
    http_status: int | None,
    final_url: str,
    crawlers: Mapping[str, bool] | None,
    pages: Sequence[Page],
    facts: Mapping | None,
    alias_table: tuple[EntityAlias, ...],
    self_id: str,
) -> list[dict]:
    """The findings, always in the same order. `pages` starts with the page asked for; `crawlers` is
    whether robots.txt lets each one read it (None when robots.txt could not be read)."""
    if read_status == "ok":
        findings = [_finding("reachable", "ok")]
    elif read_status == "robots":  # keeps *us* out: says nothing about whether the page is fine
        findings = [_finding("reachable", "unknown", reason="robots")]
    else:
        findings = [_finding("reachable", "problem", reason=read_status, http_status=http_status)]
    if read_status == "ok":
        findings.append(_finding("https", "ok" if final_url.startswith("https://") else "problem"))
    else:
        findings.append(_finding("https", "unknown", reason="not_read"))

    for purpose, when_kept_out in (("search", "problem"), ("user", "warning"), ("grounding", "warning"), ("training", "info")):
        group = [c.token for c in CRAWLERS if c.purpose == purpose]
        if crawlers is None:
            findings.append(_finding(f"crawlers_{purpose}", "unknown", reason="robots_unreadable"))
            continue
        kept_out = [t for t in group if not crawlers[t]]
        findings.append(_finding(f"crawlers_{purpose}", when_kept_out if kept_out else "ok", kept_out=kept_out))

    if read_status != "ok" or not pages:
        return findings + [_finding(c, "unknown", reason="not_read") for c in _PAGE_CHECKS]

    home = pages[0]
    hidden = home.directives & {"noindex", "none"}
    no_snippet = home.directives & {"nosnippet", "max-snippet:0"}
    findings.append(
        _finding("indexing", "problem" if hidden else "warning" if no_snippet else "ok", directives=sorted(hidden | no_snippet))
    )
    words = len(home.text.split())
    findings.append(_finding("text", "ok" if words >= MIN_WORDS else "problem", words=words))

    whole = "\n".join(p.text for p in pages)
    # Not finding something on a page we only partly read, or on pages we did not open, is weaker
    # than finding it: the page says how many pages were read.
    missing: Status = "unknown" if any(p.truncated for p in pages) else "problem"

    def on_page(check: str, found: bool) -> dict:
        return _finding(check, "ok") if found else _finding(check, missing, reason="partly_read" if missing == "unknown" else "not_found")

    findings.append(on_page("name", self_id in find_spans(whole, alias_table)))
    findings.append(on_page("address", _shows_place(whole, facts)) if _has_place(facts)
                    else _finding("address", "unknown", reason="not_confirmed"))
    hours = facts.get("hours") if facts else None
    findings.append(on_page("hours", _shows_hours(whole, hours)) if hours else _finding("hours", "unknown", reason="not_confirmed"))

    items = business_items(pages)
    microdata = sorted({t for p in pages for t in p.microdata_types if t in BUSINESS_TYPES})
    broken = sum(p.broken_markup for p in pages)
    if items or microdata:
        types = sorted({t for i in items for t in _types(i) & BUSINESS_TYPES} | set(microdata))
        findings.append(_finding("markup", "warning" if broken else "ok", types=types, broken=broken))
    else:
        # Not a "problem": markup removes guesswork, but no AI company says its answers need it.
        partly = missing == "unknown"
        findings.append(_finding("markup", "unknown" if partly else "warning", broken=broken,
                                 reason="partly_read" if partly else "not_found"))
    findings.append(_markup_vs_facts(items, facts, alias_table, self_id) if items
                    else _finding("markup_facts", "unknown", reason="no_markup"))
    has_faq = any("FAQPage" in _types(i) for p in pages for i in p.markup)
    findings.append(_finding("faq", "ok" if has_faq else "info"))
    return findings
