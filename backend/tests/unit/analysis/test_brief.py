"""The weekly brief's rules: which single step comes first, and what counts as news."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.analysis.brief import build_brief, comparison_base

NOW = datetime(2026, 12, 22, 12, tzinfo=UTC)


def _ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


GAPS = {
    "g1": {"gap_id": "g1", "gap_type": "presence", "detail": {}},
    "g2": {"gap_id": "g2", "gap_type": "representation", "detail": {"fact": "hours"}},
}
LISTING = {"recommendation_id": "r1", "gap_id": "g1", "action": "submit_to_directory", "opportunity_vi": 3.0}
FACT = {"recommendation_id": "r2", "gap_id": "g2", "action": "correct_outdated_description"}
PAGE = {"page_id": "p", "url": "https://a.example", "gap_id": "g9"}
SCHEDULE = {"enabled": True, "next_run_at": _ago(-1), "last_outcome": "started", "last_due_at": _ago(6)}


def _exp(phase: str, decided: float | None = None) -> dict:
    result = {"decided_at": _ago(decided), "verdict": "rose_after"} if decided is not None else None
    return {"experiment_id": "e", "surface": "answers", "action": "video", "competitor_id": None, "gap_id": "g1", "page": None,
            "state": {"phase": phase, "deadline": None, "result": result}}


def _brief(**over) -> dict:
    base = {
        "now": NOW, "latest": {"run_id": "r", "completed_at": _ago(1), "admissible": True}, "comparison": None,
        "experiments": [], "recommendations": [LISTING], "gaps": GAPS, "source_page": None, "failed_check_at": None,
        "schedule": SCHEDULE,
    }
    return build_brief(**{**base, **over})


def test_next_step_order():
    everything = {"recommendations": [LISTING, FACT], "experiments": [_exp("ready")], "source_page": PAGE}
    assert _brief(latest=None)["next"]["kind"] == "first_run"
    assert _brief(**everything, failed_check_at=_ago(0))["next"] == {"kind": "repair_checks", "problem": "check_failed"}
    assert _brief(**everything)["next"]["kind"] == "correct_fact"
    everything["recommendations"] = [LISTING]
    assert _brief(**everything)["next"]["kind"] == "experiment_fix"
    # No new fix while an experiment runs: it would blur the result.
    assert _brief(experiments=[_exp("waiting")])["next"]["kind"] == "wait_experiment"
    assert _brief(experiments=[_exp("baseline")], schedule=None)["next"]["kind"] == "experiment_check"
    step = _brief(source_page=PAGE)["next"]
    assert step["kind"] == "suggestion" and step["page"] == PAGE and step["gap_id"] == "g1"
    assert _brief(recommendations=[], source_page=PAGE)["next"] == {"kind": "page", "page": PAGE, "gap_id": "g9"}
    assert _brief(recommendations=[])["next"] == {"kind": "wait", "next_check_at": SCHEDULE["next_run_at"]}


def test_what_changed_is_only_this_weeks_news():
    change = {"verdict": "no_detectable_change", "delta": 0.1, "ci95": [-1, 1]}
    assert [c["kind"] for c in _brief(comparison=change, experiments=[_exp("decided", 2)])["changed"]] == ["visibility", "experiment_decided"]
    assert [c["kind"] for c in _brief(experiments=[_exp("decided", 9)])["changed"]] == ["first_check"]
    old = {"run_id": "r", "completed_at": _ago(20), "admissible": True}
    assert _brief(latest=old, comparison=change)["changed"] == [{"kind": "no_recent_check", "at": old["completed_at"]}]


def test_problems():
    b = _brief(recommendations=[LISTING, FACT], schedule={**SCHEDULE, "last_outcome": "skipped_quota"})
    assert [w["kind"] for w in b["wrong"]] == ["check_skipped", "wrong_fact", "gap"]
    # Never "nothing wrong" next to a page to fix.
    assert _brief(recommendations=[], source_page=PAGE)["wrong"] == [{"kind": "page", "page": PAGE}]
    assert _brief(recommendations=[])["wrong"] == []


def test_the_comparison_reaches_back_a_week():
    daily = [{"run_id": str(d), "completed_at": _ago(d)} for d in range(10, -1, -1)]
    assert comparison_base(daily)["run_id"] == "7"
    assert comparison_base(daily[-3:])["run_id"] == "1"
    assert comparison_base(daily[-1:]) is None
