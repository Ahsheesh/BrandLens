"""Planned experiments end to end on practice data: plan, lock, baseline, fix, follow-up, one result."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app import paths
from app.tracking import board, experiments, impact_ledger
from app.tracking.brief import weekly_brief

BRAND = "gajanan_vada_pav"
QUICK = {"baseline_checks": 2, "followup_checks": 2, "wait_days": 0}


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)


def _run(samples: int = 3) -> dict:
    from app.pipeline.runner import run_pipeline

    return run_pipeline(BRAND, providers="synthetic", samples=samples)


def _check() -> dict:
    from app.pipeline.source_check import run_source_check

    return run_source_check(BRAND, samples=2)


def _lock(snapshot: dict, surface: str = "answers", **over) -> dict:
    return experiments.lock(
        BRAND, surface=surface, recommendation_id=snapshot["recommendations"][0]["recommendation_id"], **{**QUICK, **over}
    )


def test_an_experiment_from_plan_to_result():
    e = _lock(_run())
    assert e["state"]["phase"] == "baseline" and not e["state"]["baseline_ids"] and not e["live"]
    assert len(e["targets"]) >= 6 and len(e["comparison"]) >= 4 and e["gap_id"]
    eid = e["experiment_id"]
    with pytest.raises(ValueError, match="at least one check"):
        experiments.record_fix(BRAND, eid)
    _run()
    _run()
    assert experiments.get(BRAND, eid)["state"]["phase"] == "ready"

    e = experiments.record_fix(BRAND, eid)
    assert e["state"]["phase"] == "followup" and board.load_board(BRAND)["cards"][e["suggestion_key"]]["column"] == "done"
    _run()
    assert experiments.get(BRAND, eid)["state"]["result"] is None
    _run()
    e = experiments.get(BRAND, eid)
    result = e["state"]["result"]
    assert e["state"]["phase"] == "decided" and result["verdict"] == "rose_after" and result["clear"]

    # Stored once, and it stays as it was.
    kinds = [ev["type"] for ev in impact_ledger.load_events(BRAND)]
    assert kinds.count("experiment_decided") == 1
    _run()
    assert experiments.get(BRAND, eid)["state"]["result"] == result
    assert [ev["type"] for ev in impact_ledger.load_events(BRAND)].count("experiment_decided") == 1
    # The ledger entry of the same fix points at the experiment; practice results teach nothing.
    assert {i["experiment_id"] for i in impact_ledger.evaluate_all(BRAND)} <= {eid}
    assert experiments.outcomes(BRAND) == []
    assert "experiment_decided" in [c["kind"] for c in weekly_brief(BRAND, [])["changed"]]


def test_a_web_experiment_uses_source_checks_only():
    check = _check()
    e = _lock(check, "web")
    assert e["page"]["url"] and e["providers"] == ["demo"]
    _run()  # a normal run never counts for it
    _check()
    _check()
    assert experiments.get(BRAND, e["experiment_id"])["state"]["phase"] == "ready"
    experiments.record_fix(BRAND, e["experiment_id"])
    _check()
    _check()
    state = experiments.get(BRAND, e["experiment_id"])["state"]
    assert state["phase"] == "decided" and state["result"]["primary"]["delta"] > 0


def test_one_test_per_question_at_a_time_and_stop_frees_them():
    snap = _run()
    e = _lock(snap)
    with pytest.raises(experiments.CannotPlan) as exc:
        _lock(snap)
    assert exc.value.code == "already_testing"
    assert experiments.stop(BRAND, e["experiment_id"])["state"]["reason"] == "owner"
    with pytest.raises(ValueError, match="already ended"):
        experiments.stop(BRAND, e["experiment_id"])
    _lock(snap, wait_days=1)


def test_reasons_a_fix_cannot_be_tested():
    snap = _run()
    good = experiments.draft(BRAND, surface="answers", recommendation_id=snap["recommendations"][0]["recommendation_id"])
    for over, code in (
        ({"recommendation_id": "nope"}, "unknown_recommendation"),
        ({"targets": good["targets"][:5]}, "too_few_targets"),
        ({"targets": ["zzz"] * 6}, "unknown_question"),
        ({"targets": [q["key"] for q in good["questions"]]}, "too_few_comparison"),
    ):
        with pytest.raises(experiments.CannotPlan) as exc:
            experiments.draft(BRAND, **{"surface": "answers", "recommendation_id": good["recommendation_id"], **over})
        assert exc.value.code == code
    board.save_board(BRAND, {good["suggestion_key"]: {"column": "done", "order": 0, "updated_at": "2026-12-22T10:00:00+00:00"}})
    with pytest.raises(experiments.CannotPlan) as exc:
        _lock(snap)
    assert exc.value.code == "already_done"


def test_dragging_the_card_out_of_done_at_once_only_takes_the_fix_back():
    e = _lock(_run())
    _run()
    _run()
    experiments.record_fix(BRAND, e["experiment_id"])
    cards = board.load_board(BRAND)["cards"]
    board.save_board(BRAND, {k: {**c, "column": "suggested"} for k, c in cards.items()})
    assert experiments.get(BRAND, e["experiment_id"])["state"]["phase"] == "ready"


def test_the_scheduler_asks_for_the_source_checks_a_web_experiment_needs():
    from app.orchestration.scheduler import Scheduler

    check = _check()
    e = _lock(check, "web", check_every_days=7)
    asked: list[tuple] = []
    jobs: list[dict] = []

    class Jobs:
        def list(self, _brand=None):
            return jobs

    def start(*args):
        asked.append(args)
        jobs.append({"kind": "source_check", "created_at": now.timestamp(), "status": "failed"})

    now = datetime.now(UTC) + timedelta(minutes=1)
    s = Scheduler(Jobs(), lambda *_: None, lambda _k: True, start)
    s.start_experiment_checks(now)
    assert asked == [(BRAND, "demo", e["samples"])]
    s.start_experiment_checks(now + timedelta(hours=1))  # it failed: not asked again the same day
    assert len(asked) == 1
    s.start_experiment_checks(now + timedelta(days=1))
    assert len(asked) == 2
    _check()
    s.start_experiment_checks(now + timedelta(days=3))  # one is in; the next is due a week later
    assert len(asked) == 2
    s.start_experiment_checks(now + timedelta(days=8))
    assert len(asked) == 3
