"""Facts the owner confirmed about the business — `DATA_DIR/facts/<brand_key>.json`.

Truth Check (`app.analysis.truth_check`) compares AI answers with these and nothing else: a
fact that isn't confirmed is never checked, and nothing here is guessed or filled in by an AI.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from app import paths
from app.analysis.truth_check import WEEKDAYS
from app.querysets.generator import Query

if TYPE_CHECKING:
    from app.brands.registry import BrandConfig

INTENT = "fact_check"
MAX_ITEMS = 10
MAX_TEXT = 200
MAX_NAME = 60
MAX_PRICE = 10_000_000
_CLOCK = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")

# One question per *kind* of confirmed fact, so a check asks at most four more questions.
QUESTIONS: dict[str, str] = {
    "location": "where is {brand} located",
    "hours": "what are the opening hours of {brand}",
    "prices": "what are the prices at {brand}",
    "services": "what services does {brand} offer",
}


def _path_for(brand_key: str) -> Path:
    if not brand_key or "/" in brand_key or "\\" in brand_key or brand_key.startswith("."):
        raise ValueError(f"Invalid brand_key {brand_key!r}")
    return paths.DATA_DIR / "facts" / f"{brand_key}.json"


def empty() -> dict[str, Any]:
    return {
        "address": "", "areas": [], "hours": None, "closed_days": None, "prices": [], "services": [],
        "ask_in_checks": True, "updated_at": None,
    }


def load(brand_key: str) -> dict[str, Any]:
    """The saved facts, or an empty set. A corrupt file reads as "nothing confirmed"."""
    try:
        data = json.loads(_path_for(brand_key).read_text(encoding="utf-8"))
        return {**validate(data), "updated_at": data.get("updated_at")}
    except (OSError, json.JSONDecodeError, ValueError, AttributeError):
        return empty()


def _text(value: Any, what: str, limit: int) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{what} must be text")  # surfaced as a 422 message
    value = " ".join(value.split())
    if len(value) > limit:
        raise ValueError(f"{what} must be at most {limit} characters")
    return value


def _rows(value: Any, what: str) -> list[Any]:
    if not isinstance(value, (list, tuple)):
        raise ValueError(f"{what} must be a list")  # surfaced as a 422 message
    if len(value) > MAX_ITEMS:
        raise ValueError(f"{what}: at most {MAX_ITEMS} entries")
    return list(value)


def _unique(names: Iterable[str], what: str) -> None:
    seen: set[str] = set()
    for name in names:
        if not name:
            raise ValueError(f"{what}: every entry needs a name")
        if name.casefold() in seen:
            raise ValueError(f"{what}: {name} is in the list more than once")
        seen.add(name.casefold())


def validate(data: Any) -> dict[str, Any]:
    """Clean facts, or ValueError with a plain-English message."""
    if not isinstance(data, dict):
        raise ValueError("Facts must be an object")  # surfaced as a 422 message
    areas = [a for a in (_text(x, "Area", MAX_NAME) for x in _rows(data.get("areas") or [], "Areas")) if a]

    hours = data.get("hours")
    if hours is not None:
        if not isinstance(hours, dict) or not all(_CLOCK.match(str(hours.get(k))) for k in ("open", "close")):
            raise ValueError("Opening hours need an opening and a closing time, such as 07:00 and 22:00")
        hours = {"open": hours["open"], "close": hours["close"]}

    closed = data.get("closed_days")
    if closed is not None:
        wanted = {str(d).lower() for d in _rows(closed, "Closed days")}
        if wanted - set(WEEKDAYS):
            raise ValueError("Closed days must be days of the week")
        closed = [d for d in WEEKDAYS if d in wanted]

    prices = []
    for row in _rows(data.get("prices") or [], "Prices"):
        item = _text((row or {}).get("item"), "Price item", MAX_NAME)
        try:
            low = float(row["min"])
            high = float(row["max"]) if row.get("max") is not None else low
        except (KeyError, TypeError, ValueError):
            raise ValueError(f"{item or 'Price'} needs a price in rupees") from None
        if not 0 < low <= high <= MAX_PRICE:
            raise ValueError(f"{item or 'Price'}: enter a price above 0, with the lower amount first")
        prices.append({"item": item, "min": low, "max": high})
    _unique((p["item"] for p in prices), "Prices")

    services = []
    for row in _rows(data.get("services") or [], "Services"):
        if not isinstance((row or {}).get("offered"), bool):
            raise ValueError("Say for each service whether you offer it")  # surfaced as a 422 message
        services.append({"name": _text(row.get("name"), "Service", MAX_NAME), "offered": row["offered"]})
    _unique((s["name"] for s in services), "Services")

    return {
        "address": _text(data.get("address") or "", "Address", MAX_TEXT),
        "areas": list(dict.fromkeys(areas)),
        "hours": hours,
        "closed_days": closed,
        "prices": prices,
        "services": services,
        "ask_in_checks": bool(data.get("ask_in_checks", True)),
    }


def save(brand_key: str, data: Any) -> dict[str, Any]:
    from app.tracking.store import write_atomic

    clean = {**validate(data), "updated_at": datetime.now(UTC).isoformat()}
    write_atomic(_path_for(brand_key), json.dumps(clean, indent=2, ensure_ascii=False))
    return clean


def kinds(facts: dict[str, Any]) -> list[str]:
    """Which kinds of fact are confirmed, as `QUESTIONS` keys."""
    out = ["location"] if facts["address"] or facts["areas"] else []
    out += ["hours"] if facts["hours"] or facts["closed_days"] is not None else []
    out += ["prices"] if facts["prices"] else []
    return out + (["services"] if facts["services"] else [])


def for_check(brand: BrandConfig) -> dict[str, Any] | None:
    """The input Truth Check needs (facts, the brand's cities and category), or None when nothing
    is confirmed. Stored with each run, so its wrong-fact gaps can be recomputed later."""
    facts = load(brand.brand_key)
    if not kinds(facts):
        return None
    checked = {k: facts[k] for k in ("address", "areas", "hours", "closed_days", "prices", "services")}
    return {**checked, "cities": list(brand.params.cities), "category": brand.params.category}


def extra_queries(brand: BrandConfig, already: Iterable[Query] = ()) -> list[Query]:
    """The brand-named questions a run adds for the confirmed facts, minus any the owner's own
    list already asks. Empty when nothing is confirmed or `ask_in_checks` is off."""
    facts = load(brand.brand_key)
    if not facts["ask_in_checks"]:
        return []
    asked = {q.text.casefold() for q in already}
    texts = [QUESTIONS[k].format(brand=brand.name) for k in kinds(facts)]
    return [Query(text=t, intent_type=INTENT, is_brand_named=True) for t in texts if t.casefold() not in asked]
