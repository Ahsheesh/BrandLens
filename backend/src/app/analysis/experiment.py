"""Planned experiments — pure, deterministic (METRICS_v2 §13).

An experiment is a fix with its test written down before the result is known: which questions it
should move (targets), which it should not (comparison), how many checks on each side, how long to
wait and when to decide. `evaluate` replays the stored checks against that locked plan and gives
at most one verdict, at a moment that doesn't depend on what the checks say:

- only checks that started after the plan was locked count, so the run that suggested the fix is
  never part of the baseline (a low score tends to rise again by itself);
- a check counts only if every locked AI answered most of the locked questions, so both sides
  pool the same mix of AIs;
- the last planned number of checks before the fix is compared with the first planned number after
  the waiting period. The verdict comes with the last of them, or at the deadline with those there are;
- an AI whose model changed between counted checks is left out of the comparison.

The change on the targets is the main result. The comparison questions are a check on it: the
difference between the two has its own interval, and `clear` is true only when both exclude 0.
Wording stays "rose after": nothing here shows cause.
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime, timedelta
from itertools import pairwise

from app.analysis.impact import CONFOUNDED, difference, parse_time
from app.analysis.matching import in_scope, market_drift, match
from app.analysis.stats import mde, r6

METHOD_VERSION = "exp-1"
MIN_TARGETS = 6  # below this the smallest detectable change is too large to plan with (§11)
MIN_COMPARISON = 4
MIN_AI_COVERAGE = 0.8  # share of the locked questions each locked AI must have answered in a check
MAX_HISTORY_PAIRS = 5

# phases
BASELINE, READY, WAITING, FOLLOWUP, DECIDED, STOPPED = "baseline", "ready", "waiting", "followup", "decided", "stopped"
ACTIVE_PHASES = frozenset({BASELINE, READY, WAITING, FOLLOWUP})


def propose_questions(
    questions: Sequence[str], in_gap: Iterable[str], opportunity: Mapping[str, float]
) -> tuple[list[str], list[str]] | None:
    """(targets, comparison) for a fix, or None when the brand has too few questions for both.

    The questions the gap is about come first. When the gap covers (nearly) every question there
    would be nothing to compare with, so the half with the most to gain is taken. Too few are
    topped up with the next most promising ones. Picking by score is safe here because the run it
    comes from is never part of the baseline."""
    pool = sorted(set(questions))
    most = len(pool) - MIN_COMPARISON
    if most < MIN_TARGETS:
        return None
    by_gain = sorted(pool, key=lambda q: (-opportunity.get(q, 0.0), q))
    wanted = set(in_gap)
    targets = [q for q in by_gain if q in wanted]
    if len(targets) > most:
        targets = targets[: min(most, max(MIN_TARGETS, math.ceil(len(pool) / 2)))]
    targets += [q for q in by_gain if q not in wanted][: max(0, MIN_TARGETS - len(targets))]
    chosen = set(targets)
    return targets, [q for q in pool if q not in chosen]


def pool_cells(runs: Iterable[Sequence[Mapping]]) -> list[dict]:
    """The cells of several checks added up, as if they were one larger check."""
    out: dict[tuple[str, str, str], dict] = {}
    for cells in runs:
        for c in cells:
            key = (c["q"], c["provider"], c["model"])
            old = out.get(key)
            if old is None:
                out[key] = {"q": c["q"], "provider": c["provider"], "model": c["model"], "intent": c["intent"],
                            "n": c["n"], "e": {eid: list(s) for eid, s in c["e"].items()}}
                continue
            old["n"] += c["n"]
            # An entity excluded in one check (it was added to the setup later) can't be pooled.
            old["e"] = {
                eid: [r6(a + b) for a, b in zip(s, c["e"][eid], strict=True)] for eid, s in old["e"].items() if eid in c["e"]
            }
    return [out[k] for k in sorted(out)]


def _only(cells: Iterable[Mapping], questions: set[str], providers: set[str]) -> list[Mapping]:
    return [c for c in cells if c["q"] in questions and c["provider"] in providers]


def planned_mde(
    history: Sequence[Sequence[Mapping]],
    targets: Iterable[str],
    providers: Iterable[str],
    baseline_checks: int,
    followup_checks: int,
    *,
    self_id: str = "self",
) -> dict:
    """The smallest change this plan could detect 4 times in 5: {"value", "method"}, VI points.

    One check against one other differs per question by sd1; averaging b checks before and f after
    leaves sd1 × sqrt((1/b + 1/f) / 2). sd1 comes from the brand's own past checks: how much its
    questions moved between consecutive ones ("history"), else how much the answers inside the
    newest one differ ("within_check", which misses drift between days, so it is optimistic).
    None when the brand's questions showed no spread at all, e.g. it was never named."""
    targets, providers = set(targets), set(providers)
    all_questions = {c["q"] for cells in history for c in cells}
    past = [_only(cells, all_questions, providers) for cells in history]
    variances = []
    for a, b in list(pairwise(past))[-MAX_HISTORY_PAIRS:]:
        m = match(a, b, self_id, n_bootstrap=1)
        if m["verdict"] not in ("insufficient_data", "not_named") and m["sd"]:
            variances.append(m["sd"] ** 2)
    method = "history"
    if not variances and past:
        method = "within_check"
        variances = [v for v in [_within_variance(past[-1], self_id)] if v]
    if not variances:
        return {"value": None, "method": None}
    sd = math.sqrt(statistics.fmean(variances) * (1 / baseline_checks + 1 / followup_checks) / 2)
    return {"value": r6(mde(sd, len(targets))), "method": method}


def _within_variance(cells: Sequence[Mapping], self_id: str) -> float:
    """Variance of one question's difference between two checks, from the answers' own spread."""
    total: dict[str, float] = defaultdict(float)
    answers: dict[str, int] = defaultdict(int)
    for c in cells:
        stats, n = c["e"].get(self_id), c["n"]
        if stats is None:
            continue
        answers[c["q"]] += n
        if n >= 2:
            total[c["q"]] += n * max(0.0, (stats[1] - stats[0] ** 2 / n) / (n - 1))
    return 2 * 100**2 * statistics.fmean([total[q] / answers[q] ** 2 for q in answers]) if answers else 0.0


def _covers(cells: Sequence[Mapping], questions: set[str], providers: Iterable[str]) -> bool:
    return all(
        len({c["q"] for c in cells if c["provider"] == p and c["q"] in questions}) >= MIN_AI_COVERAGE * len(questions)
        for p in providers
    )


def usable_checks(plan: Mapping, checks: Iterable[Mapping]) -> list[dict]:
    """The checks that can count for this plan, oldest first, whatever their results.

    check: {"id", "started_at", "completed_at", "usable", "samples", "cells"}."""
    questions, locked_at = set(plan["targets"]) | set(plan["comparison"]), parse_time(plan["locked_at"])
    out = []
    for c in checks:
        started, completed = parse_time(c.get("started_at")), parse_time(c.get("completed_at"))
        if (
            c.get("usable") and started and completed and started > locked_at
            and (c.get("samples") or 0) >= plan["samples"] and _covers(c["cells"], questions, plan["providers"])
        ):
            out.append({**c, "started_at": started, "completed_at": completed})
    return sorted(out, key=lambda c: (c["completed_at"], c["id"]))


def evaluate(
    plan: Mapping,
    checks: Iterable[Mapping],
    fixes: Sequence[Mapping],
    now: datetime,
    *,
    stopped_at: str | None = None,
    other_actions: Sequence[Mapping] = (),
    competitor_ids: Iterable[str] = (),
    self_id: str = "self",
    n_bootstrap: int = 1000,
) -> dict:
    """Where an experiment stands at `now`, and its result once it is decided.

    fixes: [{"done_at", "undone_at" or None}] in order. A fix that was undone is forgotten, unless a
    check ran meanwhile: that check saw the fix, so the baseline is no longer clean.
    other_actions: [{"id", "done_at", "scopes"}], the brand's other finished fixes."""
    usable = usable_checks(plan, checks)
    need_before, need_after = plan["baseline_checks"], plan["followup_checks"]

    def state(phase: str, before: Sequence[Mapping], after: Sequence[Mapping] = (), **extra: object) -> dict:
        return {
            "phase": phase, "reason": None, "done_at": None, "wait_until": None, "deadline": None, "result": None,
            "baseline_ids": [c["id"] for c in before], "followup_ids": [c["id"] for c in after], **extra,
        }

    for f in fixes:
        done, undone = parse_time(f["done_at"]), parse_time(f.get("undone_at"))
        if undone and any(c["completed_at"] > done and c["started_at"] < undone for c in usable):
            return state(STOPPED, [], reason="fix_undone")
    fix = fixes[-1] if fixes and not fixes[-1].get("undone_at") else None
    if stopped_at:
        return state(STOPPED, usable[-need_before:] if fix is None else [], reason="owner")
    if fix is None:
        before = usable[-need_before:]
        return state(READY if len(before) == need_before else BASELINE, before)

    done = parse_time(fix["done_at"])
    wait_until = done + timedelta(days=plan["wait_days"])
    deadline = wait_until + timedelta(days=plan["followup_days"])
    when = {"done_at": done.isoformat(), "wait_until": wait_until.isoformat(), "deadline": deadline.isoformat()}
    before = [c for c in usable if c["completed_at"] <= done][-need_before:]
    if not before:
        return state(STOPPED, [], reason="no_baseline", **when)
    after = [c for c in usable if c["started_at"] >= wait_until and c["completed_at"] <= deadline][:need_after]
    if len(after) < need_after and now <= deadline:
        return state(WAITING if now < wait_until else FOLLOWUP, before, after, **when)
    result = _decide(plan, before, after, other_actions, sorted(competitor_ids), self_id, n_bootstrap)
    result["decided_at"] = after[-1]["completed_at"].isoformat() if len(after) == need_after else deadline.isoformat()
    return state(DECIDED, before, after, result=result, **when)


def _models(check: Mapping, provider: str) -> set[str]:
    return {c["model"] for c in check["cells"] if c["provider"] == provider}


def _decide(
    plan: Mapping, before: Sequence[Mapping], after: Sequence[Mapping], others: Sequence[Mapping],
    competitor_ids: Sequence[str], self_id: str, n_bootstrap: int,
) -> dict:
    counted = [*before, *after]
    kept = {p for p in plan["providers"] if all(_models(c, p) == _models(before[0], p) for c in counted)}
    out: dict = {
        "verdict": "insufficient_data", "reason": None, "clear": False, "everything_moved": False,
        "primary": None, "comparison": None, "difference": None, "difference_ci95": None, "market_drift": None,
        "measured_overall": None, "confounded_by": [], "dropped_providers": sorted(set(plan["providers"]) - kept),
    }
    if not after:
        return {**out, "reason": "no_checks"}
    if not kept:
        return {**out, "reason": "model_changed"}

    targets, comparison = set(plan["targets"]), set(plan["comparison"])
    pre, post = (pool_cells(_only(c["cells"], targets | comparison, kept) for c in side) for side in (before, after))
    seed = plan["experiment_id"]
    pre_t, post_t = _only(pre, targets, kept), _only(post, targets, kept)
    primary = match(pre_t, post_t, self_id, seed_basis=seed, n_bootstrap=n_bootstrap)
    other = match(_only(pre, comparison, kept), _only(post, comparison, kept), self_id,
                  seed_basis=seed + "|comparison", n_bootstrap=n_bootstrap)
    gap, gap_ci = difference(primary, other, seed, n_bootstrap)

    verdict = primary["verdict"]
    start, end = before[0]["started_at"], after[-1]["completed_at"]
    confounders = sorted(
        str(o["id"]) for o in others
        if (t := parse_time(o.get("done_at"))) and start < t <= end and _touches(pre_t, o.get("scopes") or [])
    )
    sign = {"rose_after": 1, "fell_after": -1}.get(verdict, 0)
    if confounders and verdict != "insufficient_data":
        verdict = CONFOUNDED
    share = sum(c["n"] for c in pre_t) / sum(c["n"] for c in pre)
    moved_too = {1: ("rose_after", "leaning_up"), -1: ("fell_after", "leaning_down")}.get(sign, ())
    return {
        **out,
        "verdict": verdict,
        "reason": "too_few_matches" if verdict == "insufficient_data" else None,
        "clear": bool(sign and gap_ci and (gap_ci[0] > 0 if sign > 0 else gap_ci[1] < 0)),
        "everything_moved": other["verdict"] in moved_too,
        "primary": {k: v for k, v in primary.items() if k != "per_question"},
        "comparison": {k: other[k] for k in ("questions", "delta", "ci95", "verdict")},
        "difference": gap,
        "difference_ci95": gap_ci,
        "market_drift": market_drift(pre_t, post_t, competitor_ids),
        "measured_overall": r6(primary["delta"] * share) if primary["delta"] is not None else None,
        "confounded_by": confounders,
    }


def _touches(cells: Iterable[Mapping], scopes: Sequence[Mapping]) -> bool:
    """Whether another fix was about any of these cells (no scope = about everything)."""
    return not scopes or any(in_scope(c, s) for c in cells for s in scopes)
