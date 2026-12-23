"""Recurring runs (AC-8): one schedule per brand.

The `schedules` table with DATABASE_URL set, else `DATA_DIR/schedules.json`. A record:

    brand_key, enabled, cadence ("daily" | "weekly"), weekday (0 = Monday), hour (0-23), timezone,
    providers (the spec as chosen: "auto" or "gemini,groq"), samples, live, next_run_at (ISO UTC,
    None while disabled), last_due_at, last_job_id, last_outcome, created_at, updated_at

`last_outcome` says what happened at the last due time:
    "started"            a run was queued (`last_job_id`)
    "skipped_busy"       a run for this brand was still waiting or running
    "skipped_quota"      too few of an AI's free requests were left today for a whole run
    "skipped_providers"  the AIs chosen are no longer available, or "auto" would now mean something
                         else: real AIs where it was practice data, or the reverse. Practice
                         answers must not slip into a real history, nor quota be spent unasked.

Starting due schedules is `app.orchestration.scheduler`'s job.
"""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from app import db, paths
from app.db import tables
from app.orchestration.cadence import CADENCES, next_run

DEFAULT_TIMEZONE = "Asia/Kolkata"
MAX_SAMPLES = 10
# PRD §8: Anthropic's credit is a one-time trial kept for validation, never the scheduled loop.
NEVER_SCHEDULED = frozenset({"anthropic"})
_LOCK = threading.RLock()


def scheduled_provider_ids(spec: str) -> list[str]:
    """The AIs a scheduled run asks. ValueError, with a message safe to show, if there are none."""
    from app.collection.registry import resolve_provider_ids

    ids = resolve_provider_ids(spec)
    if (spec or "auto").strip().lower() == "auto":
        ids = [pid for pid in ids if pid not in NEVER_SCHEDULED]
        if not ids:
            raise ValueError("Only Anthropic is set up, and its trial credit is not used for scheduled runs")
    elif NEVER_SCHEDULED.intersection(ids):
        raise ValueError("Anthropic can't be scheduled: its one-time trial credit is kept for manual runs")
    return ids


def is_live(provider_ids: list[str]) -> bool:
    from app.tracking.snapshot import OFFLINE_PROVIDERS

    return any(pid not in OFFLINE_PROVIDERS for pid in provider_ids)


def build_schedule(
    brand_key: str,
    *,
    cadence: str,
    hour: int,
    weekday: int = 0,
    timezone: str = DEFAULT_TIMEZONE,
    providers: str = "auto",
    samples: int = 3,
    enabled: bool = True,
    now: datetime | None = None,
    previous: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """A validated record; ValueError with a plain-English reason otherwise. Nothing is saved."""
    now = now or datetime.now(UTC)
    if cadence not in CADENCES:
        raise ValueError(f"'cadence' must be one of: {', '.join(CADENCES)}")
    if not 0 <= hour <= 23:
        raise ValueError("'hour' must be between 0 and 23")
    if not 0 <= weekday <= 6:
        raise ValueError("'weekday' must be between 0 (Monday) and 6 (Sunday)")
    if not 1 <= samples <= MAX_SAMPLES:
        raise ValueError(f"'samples' must be between 1 and {MAX_SAMPLES}")
    try:
        ZoneInfo(timezone)
    except (KeyError, ValueError, OSError) as exc:  # unknown name, bad characters, a directory name
        raise ValueError(f"Unknown time zone {timezone!r}") from exc
    due = next_run(cadence, hour=hour, weekday=weekday, timezone=timezone, after=now)
    previous = previous or {}
    try:
        live = is_live(scheduled_provider_ids(providers))
    except ValueError:
        if enabled:
            raise
        live = previous.get("live", False)  # turning a schedule off must work when its AIs are gone
    return {
        "brand_key": brand_key,
        "enabled": enabled,
        "cadence": cadence,
        "weekday": weekday,
        "hour": hour,
        "timezone": timezone,
        "providers": (providers or "auto").strip().lower(),
        "samples": samples,
        "live": live,
        "next_run_at": due.isoformat() if enabled else None,
        "last_due_at": previous.get("last_due_at"),
        "last_job_id": previous.get("last_job_id"),
        "last_outcome": previous.get("last_outcome"),
        "created_at": previous.get("created_at") or now.isoformat(),
        "updated_at": now.isoformat(),
    }


def advance(record: dict[str, Any], now: datetime) -> dict[str, Any]:
    """The record after its due time has been handled. However many due times passed while the
    server was off, one run catches up: a burst of runs would add cost, not information."""
    due = next_run(
        record["cadence"], hour=record["hour"], weekday=record["weekday"], timezone=record["timezone"], after=now
    )
    return {**record, "last_due_at": record["next_run_at"], "next_run_at": due.isoformat()}


# --- storage


def _path():
    return paths.DATA_DIR / "schedules.json"


def read_file(path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, list) and all(isinstance(r, dict) and r.get("brand_key") for r in data):
            return data
    except ValueError:
        pass
    raise paths.DamagedFileError(path)


def _write_file(records: list[dict[str, Any]]) -> None:
    from app.tracking.store import write_atomic

    write_atomic(_path(), json.dumps(records, ensure_ascii=False, indent=2))


def list_schedules() -> list[dict[str, Any]]:
    return tables.schedules() if db.enabled() else read_file(_path())


def get_schedule(brand_key: str) -> dict[str, Any] | None:
    return next((r for r in list_schedules() if r["brand_key"] == brand_key), None)


def save_schedule(record: dict[str, Any]) -> None:
    if db.enabled():
        tables.save_schedule(record)
        return
    with _LOCK:
        others = [r for r in read_file(_path()) if r["brand_key"] != record["brand_key"]]
        _write_file([*others, record])


def replace_if_due(record: dict[str, Any], expected_next: str) -> bool:
    """Save `record` unless the schedule was edited, disabled or handled since it was read."""
    if db.enabled():
        return tables.replace_schedule_if_due(record, expected_next)
    with _LOCK:
        current = get_schedule(record["brand_key"])
        if current is None or not current["enabled"] or current["next_run_at"] != expected_next:
            return False
        save_schedule(record)
        return True


def delete_schedule(brand_key: str) -> bool:
    if db.enabled():
        return tables.delete_schedule(brand_key)
    with _LOCK:
        records = read_file(_path())
        kept = [r for r in records if r["brand_key"] != brand_key]
        if len(kept) == len(records):
            return False
        _write_file(kept)
        return True
