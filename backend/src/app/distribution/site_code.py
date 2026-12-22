"""Code an owner can paste into their website: the business details as schema.org JSON-LD, and
questions and answers in English, Hindi or Marathi. Pure: built only from facts the owner confirmed.
A fact that isn't confirmed is left out and listed as missing, never guessed.
"""

from __future__ import annotations

import html
import json
import re
from collections.abc import Mapping, Sequence
from typing import Any

from app.analysis.truth_check import WEEKDAYS

LANGUAGES = ("en", "hi", "mr")

# The most specific schema.org type we can defend from the brand's category; else LocalBusiness.
_TYPE_OF = (
    (re.compile(r"optic|eyewear|spectacle", re.I), "Optician"),
    (re.compile(r"vada|food|snack|restaurant|cafe|bakery|sweets|tea stall", re.I), "FoodEstablishment"),
    (re.compile(r"perfume|store|shop|boutique", re.I), "Store"),
)

# Hindi and Marathi written by an AI (Claude), not approved by a native speaker; the page says so.
_FAQ: dict[str, dict[str, Any]] = {
    "en": {
        "title": "Questions about {name}",
        "where": ("Where is {name}?", "{name} is at {place}."),
        "hours": ("When is {name} open?", "{name} is open from {open} to {close}."),
        "closed": ("Which days is {name} closed?", "{name} is closed on {days}."),
        "never_closed": ("Which days is {name} closed?", "{name} is open every day."),
        "price": ("How much is {item} at {name}?", "{item}: {price}."),
        "offered": ("Does {name} offer {service}?", "Yes, {name} offers {service}."),
        "not_offered": ("Does {name} offer {service}?", "No, {name} does not offer {service}."),
        "range": "₹{low} to ₹{high}",
        "days": ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"),
    },
    "hi": {
        "title": "{name} के बारे में सवाल",
        "where": ("{name} कहां है?", "{name} का पता: {place}."),
        "hours": ("{name} कब खुला रहता है?", "{name} का समय: {open} से {close} तक."),
        "closed": ("{name} किस दिन बंद रहता है?", "बंद रहने के दिन: {days}."),
        "never_closed": ("{name} किस दिन बंद रहता है?", "{name} हर दिन खुला रहता है."),
        "price": ("{name} में {item} की कीमत कितनी है?", "{item}: {price}."),
        "offered": ("क्या {name} में {service} की सुविधा है?", "हां, {name} में {service} की सुविधा है."),
        "not_offered": ("क्या {name} में {service} की सुविधा है?", "नहीं, {name} में {service} की सुविधा नहीं है."),
        "range": "₹{low} से ₹{high}",
        "days": ("सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"),
    },
    "mr": {
        "title": "{name} बद्दल प्रश्न",
        "where": ("{name} कुठे आहे?", "{name} चा पत्ता: {place}."),
        "hours": ("{name} कधी उघडे असते?", "{name} ची वेळ: {open} ते {close}."),
        "closed": ("{name} कोणत्या दिवशी बंद असते?", "बंद असण्याचे दिवस: {days}."),
        "never_closed": ("{name} कोणत्या दिवशी बंद असते?", "{name} दररोज उघडे असते."),
        "price": ("{name} मध्ये {item} ची किंमत किती आहे?", "{item}: {price}."),
        "offered": ("{name} मध्ये {service} ची सोय आहे का?", "होय, {name} मध्ये {service} ची सोय आहे."),
        "not_offered": ("{name} मध्ये {service} ची सोय आहे का?", "नाही, {name} मध्ये {service} ची सोय नाही."),
        "range": "₹{low} ते ₹{high}",
        "days": ("सोमवार", "मंगळवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"),
    },
}


def jsonld(data: Mapping[str, Any]) -> str:
    """JSON safe to put inside a <script>: a "</script>" in a shop's name can't end the block."""
    text = json.dumps(data, indent=2, ensure_ascii=False)
    return text.replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e")


def script_block(data: Mapping[str, Any]) -> str:
    return f'<script type="application/ld+json">\n{jsonld(data)}\n</script>'


def faq_schema(pairs: Sequence[tuple[str, str]]) -> dict[str, Any]:
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in pairs
        ],
    }


def business_type(category: str) -> str:
    return next((name for pattern, name in _TYPE_OF if pattern.search(category)), "LocalBusiness")


def missing_facts(facts: Mapping[str, Any]) -> list[str]:
    """What the owner would have to confirm for the code to be complete."""
    out = [] if facts["address"] else ["address"]
    out += [] if facts["hours"] else ["hours"]
    out += [] if facts["closed_days"] is not None else ["closed_days"]
    out += [] if facts["prices"] else ["prices"]
    return out + ([] if facts["services"] else ["services"])


def _money(value: float) -> str:
    return f"{value:g}" if value < 1_000_000 else f"{value:.0f}"


def business_schema(name: str, category: str, url: str | None, facts: Mapping[str, Any]) -> dict[str, Any]:
    data: dict[str, Any] = {"@context": "https://schema.org", "@type": business_type(category), "name": name}
    if url:
        data["url"] = url
    if facts["address"]:
        data["address"] = {"@type": "PostalAddress", "streetAddress": facts["address"]}
    if facts["areas"]:
        data["areaServed"] = facts["areas"]
    # Opening hours need days too. Without confirmed closed days we don't know them, so none are stated.
    if facts["hours"] and facts["closed_days"] is not None:
        data["openingHoursSpecification"] = [{
            "@type": "OpeningHoursSpecification",
            "dayOfWeek": [d.capitalize() for d in WEEKDAYS if d not in facts["closed_days"]],
            "opens": facts["hours"]["open"],
            "closes": facts["hours"]["close"],
        }]
    if facts["prices"]:
        low, high = min(p["min"] for p in facts["prices"]), max(p["max"] for p in facts["prices"])
        data["priceRange"] = f"₹{_money(low)}" if low == high else f"₹{_money(low)}-₹{_money(high)}"
    offered = [s["name"] for s in facts["services"] if s["offered"]]
    if offered:
        data["makesOffer"] = [{"@type": "Offer", "itemOffered": {"@type": "Service", "name": s}} for s in offered]
    return data


def faq_pairs(name: str, facts: Mapping[str, Any], language: str = "en") -> list[tuple[str, str]]:
    words = _FAQ[language]
    pairs: list[tuple[str, str]] = []

    def add(key: str, **values: str) -> None:
        q, a = (part.format(name=name, **values) for part in words[key])
        pairs.append((q, re.sub(r"\.$", "।", a) if language == "hi" else a))

    if facts["address"] or facts["areas"]:
        add("where", place=(facts["address"] or ", ".join(facts["areas"])).rstrip("."))
    if facts["hours"]:
        add("hours", open=facts["hours"]["open"], close=facts["hours"]["close"])
    if facts["closed_days"] is not None:
        days = [words["days"][WEEKDAYS.index(d)] for d in facts["closed_days"]]
        add("closed", days=", ".join(days)) if days else add("never_closed")
    for p in facts["prices"]:
        low, high = _money(p["min"]), _money(p["max"])
        add("price", item=p["item"], price=f"₹{low}" if low == high else words["range"].format(low=low, high=high))
    for s in facts["services"]:
        add("offered" if s["offered"] else "not_offered", service=s["name"])
    return pairs


def faq_html(name: str, pairs: Sequence[tuple[str, str]], language: str = "en") -> str:
    """The same questions as ordinary text on the page: this is the part people and AI both read."""
    rows = "\n".join(f"  <h3>{html.escape(q)}</h3>\n  <p>{html.escape(a)}</p>" for q, a in pairs)
    title = html.escape(_FAQ[language]["title"].format(name=name))
    return f'<section lang="{language}">\n  <h2>{title}</h2>\n{rows}\n</section>'


def site_code(name: str, category: str, url: str | None, facts: Mapping[str, Any], local_name: str | None = None) -> dict[str, Any]:
    """Everything to paste. `local_name`: the name in Devanagari, for the Hindi and Marathi versions."""
    faqs = []
    for language in LANGUAGES:
        shown = name if language == "en" else local_name or name
        pairs = faq_pairs(shown, facts, language)
        if pairs:
            faqs.append({
                "language": language,
                "html": faq_html(shown, pairs, language),
                "json_ld": script_block(faq_schema(pairs)),
                "native_checked": language == "en",
            })
    has_facts = bool(faqs)
    return {
        "business": script_block(business_schema(name, category, url, facts)) if has_facts else None,
        "faqs": faqs,
        "missing_facts": missing_facts(facts),
    }
