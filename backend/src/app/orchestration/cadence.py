"""When a schedule is next due — pure, no I/O and no clock.

A schedule is a wall-clock time in a named time zone ("Mondays at 9 in Asia/Kolkata"), so the UTC
gap between two runs changes by an hour where clocks do. An hour that a clock change skips is
moved forward by the length of the change; one that happens twice uses the first.
"""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

DAILY, WEEKLY = "daily", "weekly"
CADENCES = (DAILY, WEEKLY)


def next_run(cadence: str, *, hour: int, weekday: int, timezone: str, after: datetime) -> datetime:
    """The first due time strictly after `after` (aware), in UTC. `weekday` is 0 = Monday to
    6 = Sunday and only matters for a weekly schedule."""
    zone = ZoneInfo(timezone)
    day = after.astimezone(zone).date()
    if cadence == WEEKLY:
        day += timedelta(days=(weekday - day.weekday()) % 7)
        step = timedelta(days=7)
    elif cadence == DAILY:
        step = timedelta(days=1)
    else:
        raise ValueError(f"unknown cadence {cadence!r}")
    while True:
        due = datetime.combine(day, time(hour), tzinfo=zone).astimezone(UTC)
        if due > after:
            return due
        day += step
