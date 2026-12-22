"""Keeps schedules inside each provider's daily request limit.

The limit is DAILY_REQUEST_LIMITS where the user set one, else the published free tier
(collection.usage.FREE_TIERS). It is checked when a schedule is saved, against every schedule that
can fall on the same day, and again when a run is due, against the requests already sent today.
A run that would hit the limit part-way is not started: it would use up the quota and still be too
incomplete to compare with other runs. Retries are not planned for, only counted once sent.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from app.brands.registry import BrandConfig, get_brand
from app.collection import trace
from app.collection.usage import FREE_TIERS
from app.config.settings import Settings
from app.orchestration import schedules
from app.orchestration.cadence import DAILY


def parse_limits(raw: str | None) -> dict[str, int | None]:
    """"groq=14400,gemini=none" -> {"groq": 14400, "gemini": None}. Entries that make no sense are
    ignored, leaving the published limit in force."""
    out: dict[str, int | None] = {}
    for part in (raw or "").split(","):
        provider_id, _, value = (p.strip().lower() for p in part.partition("="))
        if value == "none":
            out[provider_id] = None
        elif value.isdecimal():
            out[provider_id] = int(value)
    return out


def daily_request_limit(provider_id: str) -> int | None:
    own = parse_limits(Settings().daily_request_limits)
    if provider_id in own:
        return own[provider_id]
    tier = FREE_TIERS.get(provider_id)
    return tier.requests_per_day if tier else None


def requests_per_provider(brand: BrandConfig, samples: int) -> int:
    """Requests one run sends to each of its AIs, Truth Check questions included, without retries."""
    from app.querysets import custom

    questions = custom.get_questions(brand)
    return (questions["scored_count"] + questions["unscored_count"] + len(questions["fact_questions"])) * samples


def over_daily_limit(record: dict[str, Any], brand: BrandConfig) -> str | None:
    """Why this schedule can't be added to the others, or None if it fits.

    The busiest day it can fall on counts: every other daily schedule, plus the weekly ones on the
    same weekday (for a daily schedule, on whichever weekday has the most)."""
    if not record["enabled"] or not record["live"]:
        return None
    others = []
    for other in schedules.list_schedules():
        if other["brand_key"] == record["brand_key"] or not other["enabled"]:
            continue
        try:
            ids = schedules.scheduled_provider_ids(other["providers"])
            others.append((other, ids, requests_per_provider(get_brand(other["brand_key"]), other["samples"])))
        except (KeyError, ValueError):  # its brand or AIs are gone, so it will not run
            continue
    own = requests_per_provider(brand, record["samples"])
    for provider_id in schedules.scheduled_provider_ids(record["providers"]):
        limit = daily_request_limit(provider_id)
        if limit is None:
            continue
        daily = sum(n for o, ids, n in others if provider_id in ids and o["cadence"] == DAILY)
        by_weekday = [
            sum(n for o, ids, n in others if provider_id in ids and o["cadence"] != DAILY and o["weekday"] == day)
            for day in range(7)
        ]
        weekly = max(by_weekday) if record["cadence"] == DAILY else by_weekday[record["weekday"]]
        planned = own + daily + weekly
        if planned > limit:
            return (
                f"Schedules would send {provider_id} {planned} requests on one day, but its limit is {limit}. "
                "Ask each question fewer times, pick another day, or choose other AIs"
            )
    return None


def sent_today(provider_ids: Iterable[str], now: datetime) -> dict[str, int]:
    """Requests already sent to each AI today (UTC), whatever they were for. Images have their own quota."""
    today = now.astimezone(UTC).date().isoformat()
    sent = dict.fromkeys(provider_ids, 0)
    for call in trace.load():
        if call["provider_id"] in sent and call["at"][:10] == today and call["purpose"] != trace.CAMPAIGN_IMAGE:
            sent[call["provider_id"]] += 1
    return sent


def room_today(brand_key: str, provider_ids: list[str], samples: int, now: datetime) -> bool:
    """Whether every AI has enough of today's (UTC) requests left for a whole run."""
    limits = {pid: limit for pid in provider_ids if (limit := daily_request_limit(pid)) is not None}
    if not limits:
        return True
    sent = sent_today(limits, now)
    needed = requests_per_provider(get_brand(brand_key), samples)
    return all(sent[pid] + needed <= limit for pid, limit in limits.items())
