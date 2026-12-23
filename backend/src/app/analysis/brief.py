"""The weekly brief — pure, deterministic: what changed, what is wrong, the one thing to do next.

It only selects and orders numbers other modules already produced; no AI writes any of it. Every
item is {"kind", ...facts}, and the UI words each kind in the reader's language.

`next` is the first rule that applies: repair checks, correct a wrong fact, finish a step an
experiment waits for, then the best open suggestion, else wait. A new fix is not suggested while an
experiment is running, because it would make that result unreadable.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta

from app.analysis.impact import parse_time

PERIOD = timedelta(days=7)
# A shop reaches a "best of" page or directory by being listed on it, so a page that AI answers
# already cite is the concrete version of these suggestions.
LISTING_ACTIONS = frozenset({"submit_to_directory", "pitch_listicle", "seek_review_coverage"})
SKIPPED = frozenset({"skipped_providers", "skipped_quota"})


def comparison_base(runs: Sequence[Mapping]) -> Mapping | None:
    """The run the newest one is compared with: the newest that is about a week older, so that
    daily checks aren't judged against yesterday every day; else the one before it."""
    if len(runs) < 2:
        return None
    latest = parse_time(runs[-1]["completed_at"])
    week_old = [r for r in runs[:-1] if latest - parse_time(r["completed_at"]) >= PERIOD - timedelta(hours=12)]
    return week_old[-1] if week_old else runs[-2]


def build_brief(
    *,
    now: datetime,
    latest: Mapping | None,
    comparison: Mapping | None,
    experiments: Sequence[Mapping],
    recommendations: Sequence[Mapping],
    gaps: Mapping[str, Mapping],
    source_page: Mapping | None,
    failed_check_at: str | None,
    schedule: Mapping | None,
) -> dict:
    """latest: {"run_id", "completed_at", "admissible", "status"} of the newest run.
    comparison: a `matching.match` result plus "from_at"/"to_at".
    recommendations: the open ones of the newest run, best first, each with its "gap_id".
    source_page: the most used page that leaves the brand out, not yet being fixed."""
    running = [e for e in experiments if e["state"]["phase"] not in ("decided", "stopped")]
    next_run_at = schedule["next_run_at"] if schedule and schedule["enabled"] else None

    changed: list[dict] = []
    recent = latest is not None and now - parse_time(latest["completed_at"]) <= PERIOD
    if recent and comparison is not None:
        changed.append({"kind": "visibility", **comparison})
    elif recent:
        changed.append({"kind": "first_check", "at": latest["completed_at"]})
    elif latest is not None:
        changed.append({"kind": "no_recent_check", "at": latest["completed_at"]})
    for e in experiments:
        result = e["state"]["result"]
        if result and now - parse_time(result["decided_at"]) <= PERIOD:
            changed.append({"kind": "experiment_decided", **_about(e), "result": result})

    wrong: list[dict] = []
    if failed_check_at:
        wrong.append({"kind": "check_failed", "at": failed_check_at})
    if schedule and schedule["enabled"] and schedule["last_outcome"] in SKIPPED:
        wrong.append({"kind": "check_skipped", "outcome": schedule["last_outcome"], "at": schedule["last_due_at"]})
    if latest is not None and not latest["admissible"]:
        wrong.append({"kind": "check_incomplete", "at": latest["completed_at"]})
    broken = wrong[0] if wrong else None
    facts = [r for r in recommendations if gaps[r["gap_id"]]["gap_type"] == "representation"]
    for r in facts:
        if gaps[r["gap_id"]] not in [w.get("gap") for w in wrong]:
            wrong.append({"kind": "wrong_fact", "gap": gaps[r["gap_id"]]})
    others = [r for r in recommendations if gaps[r["gap_id"]]["gap_type"] != "representation"]
    if others:
        biggest = max(others, key=lambda r: r.get("opportunity_vi") or 0.0)
        wrong.append({"kind": "gap", "gap": gaps[biggest["gap_id"]]})
    elif source_page:
        wrong.append({"kind": "page", "page": source_page})

    waiting = next((e for e in running if e["state"]["phase"] == "ready"), None)
    starved = next(
        (e for e in running if e["surface"] == "answers" and e["state"]["phase"] in ("baseline", "followup") and not next_run_at),
        None,
    )
    if latest is None:
        step: dict = {"kind": "first_run"}
    elif broken:
        step = {"kind": "repair_checks", "problem": broken["kind"]}
    elif facts:
        step = {"kind": "correct_fact", **_suggestion(facts[0]), "gap": gaps[facts[0]["gap_id"]]}
    elif waiting:
        step = {"kind": "experiment_fix", **_about(waiting)}
    elif starved:
        step = {"kind": "experiment_check", **_about(starved)}
    elif running:
        step = {"kind": "wait_experiment", **_about(running[0]), "next_check_at": next_run_at}
    elif others:
        named = source_page if source_page and others[0]["action"] in LISTING_ACTIONS else None
        step = {"kind": "suggestion", **_suggestion(others[0]), "gap": gaps[others[0]["gap_id"]], "page": named}
    elif source_page:
        step = {"kind": "page", "page": source_page, "gap_id": source_page["gap_id"]}
    else:
        step = {"kind": "wait", "next_check_at": next_run_at}
    return {"changed": changed, "wrong": wrong, "next": step}


def _about(e: Mapping) -> dict:
    return {
        "experiment_id": e["experiment_id"], "surface": e["surface"], "action": e["action"], "competitor_id": e["competitor_id"],
        "gap_id": e["gap_id"], "page_url": (e["page"] or {}).get("url"), "phase": e["state"]["phase"],
        "deadline": e["state"]["deadline"],
    }


def _suggestion(r: Mapping) -> dict:
    keys = ("recommendation_id", "gap_id", "action", "competitor_id", "expected_gain_vi", "mde", "below_mde", "confidence")
    return {k: r.get(k) for k in keys}
