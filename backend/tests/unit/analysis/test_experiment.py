"""Planned experiments: which checks count, when the one verdict comes, and its error rates."""

from __future__ import annotations

import random
import statistics
from datetime import UTC, datetime, timedelta

from app.analysis import experiment as x
from tests.unit.analysis.test_matching import PROVIDERS, _cell, _simulate

T0 = datetime(2026, 1, 1, tzinfo=UTC)
QS = [f"q{i:02d}" for i in range(17)]
TARGETS, COMPARISON = QS[:8], QS[8:]


def _plan(**over) -> dict:
    return {
        "experiment_id": "exp-1", "targets": TARGETS, "comparison": COMPARISON, "providers": list(PROVIDERS), "samples": 3,
        "baseline_checks": 3, "followup_checks": 3, "wait_days": 2, "followup_days": 10, "locked_at": T0.isoformat(), **over,
    }


def _at(day: float) -> str:
    return (T0 + timedelta(days=day)).isoformat()


def _check(day: float, cells=None, *, target=1, other=1, usable=True, samples=3, model=None) -> dict:
    if cells is None:
        cells = [
            _cell(q, p, (target if q in TARGETS else other) + (i % 2 if (target if q in TARGETS else other) else 0), model=model)
            for i, q in enumerate(QS) for p in PROVIDERS
        ]
    return {"id": f"c{day}", "started_at": _at(day), "completed_at": _at(day + 0.01), "usable": usable, "samples": samples, "cells": cells}


BEFORE = [_check(1), _check(2), _check(3)]
FIX = [{"done_at": _at(4), "undone_at": None}]


def _eval(checks, fixes=FIX, day=30.0, plan=None, **kw) -> dict:
    return x.evaluate(plan or _plan(), checks, fixes, T0 + timedelta(days=day), n_bootstrap=200, **kw)


def test_the_run_that_suggested_the_fix_is_never_baseline():
    state = _eval([_check(-1), *BEFORE[:2]], fixes=[])
    assert state["phase"] == "baseline" and state["baseline_ids"] == ["c1", "c2"]
    assert _eval(BEFORE, fixes=[])["phase"] == "ready"


def test_checks_that_differ_from_the_plan_do_not_count():
    one_ai = [c for c in _check(2)["cells"] if c["provider"] == PROVIDERS[0]]
    checks = [_check(1, usable=False), _check(2, one_ai), _check(3, samples=1)]
    assert _eval(checks, fixes=[])["baseline_ids"] == []


def test_no_verdict_before_the_last_planned_check_or_the_deadline():
    after = [_check(5, target=2), _check(7, target=2), _check(8, target=2), _check(9, target=2)]
    assert _eval(BEFORE, day=5)["phase"] == "waiting"
    # The check on day 5 falls inside the waiting period.
    early = _eval([*BEFORE, *after[:3]], day=8.5)
    assert early["phase"] == "followup" and early["followup_ids"] == ["c7", "c8"] and early["result"] is None
    done = _eval([*BEFORE, *after], day=9.5)
    assert done["phase"] == "decided" and done["result"]["decided_at"] == after[-1]["completed_at"]
    # Later checks never change it.
    later = _eval([*BEFORE, *after, _check(10, target=0), _check(11, target=0)], day=40)
    assert later["result"] == done["result"]


def test_deadline_decides_with_the_checks_there_are():
    late = _eval([*BEFORE, _check(7), _check(20)], day=30)
    assert late["phase"] == "decided" and late["followup_ids"] == ["c7"] and late["result"]["decided_at"] == _at(16)
    assert _eval(BEFORE, day=30)["result"]["reason"] == "no_checks"


def test_a_rise_only_on_the_targets_is_clear():
    r = _eval([*BEFORE, *(_check(d, target=2) for d in (7, 8, 9))])["result"]
    assert r["verdict"] == "rose_after" and r["clear"] and not r["everything_moved"]
    assert r["comparison"]["delta"] == 0 and r["difference_ci95"][0] > 0


def test_a_rise_everywhere_says_so():
    r = _eval([*BEFORE, *(_check(d, target=2, other=2) for d in (7, 8, 9))])["result"]
    assert r["verdict"] == "rose_after" and r["everything_moved"] and not r["clear"]


def test_an_ai_whose_model_changed_is_left_out():
    def mixed(day):
        cells = [c if c["provider"] == "gemini" else {**c, "model": "new"} for c in _check(day, target=2)["cells"]]
        return _check(day, cells)

    r = _eval([*BEFORE, mixed(7), mixed(8), mixed(9)])["result"]
    assert r["dropped_providers"] == ["groq"] and r["verdict"] == "rose_after"
    r = _eval([*BEFORE, *(_check(d, model="new") for d in (7, 8, 9))])["result"]
    assert r["verdict"] == "insufficient_data" and r["reason"] == "model_changed"


def test_another_fix_on_the_same_questions_confounds():
    checks = [*BEFORE, *(_check(d, target=2) for d in (7, 8, 9))]

    def other(day, **scope):
        return [{"id": "imp-2", "done_at": _at(day), "scopes": [scope] if scope else []}]

    assert _eval(checks, other_actions=other(8))["result"]["verdict"] == "confounded"
    assert _eval(checks, other_actions=other(8, questions=[TARGETS[0]]))["result"]["verdict"] == "confounded"
    assert _eval(checks, other_actions=other(8, questions=COMPARISON))["result"]["verdict"] == "rose_after"
    assert _eval(checks, other_actions=other(12))["result"]["verdict"] == "rose_after"


def test_undoing_the_fix():
    undone = [{"done_at": _at(4), "undone_at": _at(4.1)}]
    assert _eval(BEFORE, fixes=undone)["phase"] == "ready"  # a slip: no check saw it
    seen = _eval([*BEFORE, _check(5)], fixes=[{"done_at": _at(4), "undone_at": _at(6)}])
    assert seen["phase"] == "stopped" and seen["reason"] == "fix_undone"


def test_a_fix_before_any_check_cannot_be_judged():
    state = _eval([_check(6)])
    assert state["phase"] == "stopped" and state["reason"] == "no_baseline"


def test_question_proposal():
    gains = {q: float(i) for i, q in enumerate(QS)}
    targets, comparison = x.propose_questions(QS, QS, gains)
    assert targets == QS[:7:-1] and set(targets) | set(comparison) == set(QS)
    targets, _ = x.propose_questions(QS, QS[:3], gains)
    assert set(targets) == {*QS[:3], *QS[-3:]}  # three about the gap, topped up with the most promising
    assert x.propose_questions(QS[:9], QS[:9], gains) is None


def test_planned_mde_needs_something_to_estimate_from():
    never = [_cell(q, p, 0) for q in QS for p in PROVIDERS]
    assert x.planned_mde([never, never], TARGETS, PROVIDERS, 3, 3) == {"value": None, "method": None}
    rng = random.Random(1)
    runs = [_simulate([0.2] * 17, rng) for _ in range(3)]
    one, many = (x.planned_mde(runs, TARGETS, PROVIDERS, k, k)["value"] for k in (1, 3))
    assert abs(many * 3**0.5 - one) < 1e-4
    assert x.planned_mde(runs[:1], TARGETS, PROVIDERS, 3, 3)["method"] == "within_check"


def _trial(rng: random.Random, lift: float | None, shift: float = 0.0) -> dict:
    rates = [rng.uniform(0, 0.4) for _ in QS]
    if lift is None:  # exactly the change the plan said it could detect
        history = [_simulate(rates, rng) for _ in range(3)]
        lift = x.planned_mde(history, TARGETS, PROVIDERS, 3, 3)["value"] / 50
    after = [p + shift + (lift if q in TARGETS else 0) for p, q in zip(rates, QS, strict=True)]
    checks = [_check(d, _simulate(rates, rng)) for d in (1, 2, 3)] + [_check(d, _simulate(after, rng)) for d in (7, 8, 9)]
    return _eval(checks, plan=_plan(experiment_id=str(rng.random())))["result"]


def test_false_alarms_and_power():
    rng = random.Random(20261222)
    same = [_trial(rng, 0.0) for _ in range(200)]
    assert statistics.fmean(r["verdict"] in ("rose_after", "fell_after") for r in same) <= 0.09
    planned = [_trial(rng, None) for _ in range(150)]
    assert statistics.fmean(r["verdict"] == "rose_after" for r in planned) >= 0.72
    # Everything rose together (e.g. a quiet model update): rarely presented as being about the fix.
    shifted = [_trial(rng, 0.0, shift=0.08) for _ in range(200)]
    assert statistics.fmean(r["clear"] for r in shifted) <= 0.06
