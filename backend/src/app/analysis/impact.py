"""Impact evaluation: did visibility change after an action was done? — pure, deterministic.

"Proof of working" without causal overclaiming (PRD §4, §11.6). For one completed action
(an impact-ledger entry), comparing the last admissible run *before* it was done with the
*first* admissible run after it that can be compared. That comparison gives the one verdict.
Judging again after every new run would find a "change" in an unchanged brand about one time in
four over eight runs, so later runs are only reported as a reading (`latest_reading`), without
a verdict.

- **Primary estimate**: the matched paired change in the brand's VI on the cells the
  action's gaps are about (the gaps' scope), with its interval, MDE and verdict
  (`matching.match`). When that scope has too few questions for a verdict (a question type
  often has 3), the overall index is used instead and `basis` says so — a diluted but
  testable read rather than a guaranteed "insufficient data".
- **Robustness checks**, reported next to it, never folded into it:
    - *untargeted*: the same comparison on the brand's other cells; when they moved just as
      much, the change is probably not about this action (a difference-in-differences read,
      with its own 95% interval);
    - *market drift*: the mean change in competitors' VI on the same cells — a model update
      that reshuffles everyone shows up here;
    - *placebo rate*: how often the same comparison fired ("rose"/"fell") between earlier
      consecutive runs when nothing was done — the empirical false-alarm rate for this brand.
      Pairs with a finished action between them are left out.
- **Baseline reused**: the run before the action is the one that first found the gap. A gap is
  found when a score happens to be low, so the next score tends to be higher whatever is done.
  A rise from such a baseline is reported but gets no verdict; a run between finding the gap
  and acting on it gives a fair one.
- **Confounded**: another action was completed inside the same window with an overlapping
  scope; the change can't be attributed to either one.
- **Prediction check**: the expected gain recorded when the action was marked done vs the
  measured change converted to overall-index points (scoped change × the scope's share of
  answers), which is what `opportunity.calibrated_priors` learns from.

Wording stays "measured change after …": a verdict says the index rose after the action,
not that the action raised it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, datetime
from itertools import pairwise

from app.analysis.matching import DEFAULT_BASE_SEED, in_scope, market_drift, match
from app.analysis.stats import (
    MIN_MATCHED_QUESTIONS,
    difference_ci95,
    paired_summary,
    r6,
    rng_for,
)

WAITING = "waiting"
CONFOUNDED = "confounded"
NO_BASELINE = "no_baseline"
BASELINE_REUSED = "baseline_reused"


def parse_time(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    if not isinstance(value, str) or not value:
        return None
    try:
        at = datetime.fromisoformat(value)
    except ValueError:
        return None
    return at if at.tzinfo else at.replace(tzinfo=UTC)


def _scoped(cells: Iterable[Mapping], scopes: Sequence[Mapping]) -> list[Mapping]:
    """Cells in any of the scopes (an empty scope = every cell)."""
    if not scopes or any(not s for s in scopes):
        return list(cells)
    return [c for c in cells if any(in_scope(c, s) for s in scopes)]


def _outside(cells: Iterable[Mapping], scopes: Sequence[Mapping]) -> list[Mapping]:
    if not scopes or any(not s for s in scopes):
        return []
    return [c for c in cells if not any(in_scope(c, s) for s in scopes)]


def scopes_overlap(a: Sequence[Mapping], b: Sequence[Mapping]) -> bool:
    """Whether two actions' scopes can touch the same cells (conservative: provider vs intent
    scopes always overlap, since a provider answers every intent)."""
    if not a or not b or any(not s for s in a) or any(not s for s in b):
        return True
    for sa in a:
        for sb in b:
            if sa.get("provider_id") and sb.get("provider_id") and sa["provider_id"] != sb["provider_id"]:
                continue
            if sa.get("intent_type") and sb.get("intent_type") and sa["intent_type"] != sb["intent_type"]:
                continue
            if sa.get("questions") and sb.get("questions") and not set(sa["questions"]) & set(sb["questions"]):
                continue
            return True
    return False


def _usable(runs: Sequence[Mapping]) -> list[Mapping]:
    return [r for r in runs if r.get("admissible", True) and r.get("cells") and parse_time(r.get("completed_at"))]


def _baseline(entry: Mapping, before: Sequence[Mapping], pre: Mapping) -> str:
    """"fresh" when the entry's gaps were already known before the baseline run, "reused" when the
    baseline is the run that found them, "unknown" when the runs don't carry their gap ids."""
    wanted = set(entry.get("gap_ids") or ())
    if not wanted or pre.get("gap_ids") is None:
        return "unknown"
    if not wanted & set(pre["gap_ids"]):
        return "fresh"  # found by another run
    earlier = before[: next(i for i, r in enumerate(before) if r is pre)]
    if earlier and earlier[-1].get("gap_ids") is None:
        return "unknown"
    return "fresh" if earlier and wanted & set(earlier[-1]["gap_ids"]) else "reused"


def difference(primary: Mapping, other: Mapping, seed_basis: str, n_bootstrap: int) -> tuple[float | None, list[float] | None]:
    """Targeted minus untargeted change, with its 95% interval. When both cover the same questions
    (an action aimed at one AI) the questions are paired; otherwise they are separate samples."""
    if primary["delta"] is None or other["delta"] is None:
        return None, None
    a = {q: v["after"] - v["before"] for q, v in primary["per_question"].items()}
    b = {q: v["after"] - v["before"] for q, v in other["per_question"].items()}
    diff = r6(primary["delta"] - other["delta"])
    if set(a) == set(b):
        rng = rng_for(DEFAULT_BASE_SEED, seed_basis, "did")
        return diff, paired_summary([a[q] - b[q] for q in sorted(a)], rng, n_bootstrap)["ci95"]
    return diff, difference_ci95(list(a.values()), list(b.values()))


def evaluate(
    entry: Mapping,
    runs: Sequence[Mapping],
    competitor_ids: Iterable[str],
    *,
    other_entries: Sequence[Mapping] = (),
    self_id: str = "self",
    n_bootstrap: int = 1000,
) -> dict:
    """Evaluate one ledger entry against the brand's runs (oldest first).

    entry: {"ledger_id", "done_at", "closed_at"?, "scopes": [scope, ...], "prediction"?: {...}}
    runs:  [{"run_id", "completed_at", "admissible", "cells", "gap_ids"?}, ...]
    other_entries: the brand's other entries (for the confounding check and the placebo rate).
    """
    competitor_ids = sorted(competitor_ids)
    done_at = parse_time(entry.get("done_at"))
    closed_at = parse_time(entry.get("closed_at"))
    scopes = list(entry.get("scopes") or [])
    usable = _usable(runs)
    base: dict = {"ledger_id": entry.get("ledger_id"), "pre_run_id": None, "post_run_id": None}
    if done_at is None:
        return {**base, "status": NO_BASELINE}

    before = [r for r in usable if parse_time(r["completed_at"]) <= done_at]
    after = [
        r for r in usable
        if parse_time(r["completed_at"]) > done_at and (closed_at is None or parse_time(r["completed_at"]) <= closed_at)
    ]
    pre_id = entry.get("pre_run_id")
    pre = next((r for r in before if r["run_id"] == pre_id), before[-1] if before else None)
    if pre is None:
        return {**base, "status": NO_BASELINE}
    if not after:
        return {**base, "pre_run_id": pre["run_id"], "status": WAITING}

    def compare(post: Mapping) -> tuple[str, dict, dict, list, list]:
        """(basis, primary, targeted, pre cells, post cells) against one later run."""
        basis_seed = f"{entry.get('ledger_id')}|{post['run_id']}"
        a, b = _scoped(pre["cells"], scopes), _scoped(post["cells"], scopes)
        targeted = match(a, b, self_id, seed_basis=basis_seed, n_bootstrap=n_bootstrap)
        if targeted["questions"] >= MIN_MATCHED_QUESTIONS or len(a) == len(pre["cells"]):
            return "targeted", targeted, targeted, a, b
        a, b = list(pre["cells"]), list(post["cells"])
        overall = match(a, b, self_id, seed_basis=basis_seed + "|overall", n_bootstrap=n_bootstrap)
        return "overall", overall, targeted, a, b

    # The first run that can be compared decides, once; none yet -> show the newest attempt.
    for post in after:
        basis, primary, targeted, pre_cells, post_cells = compare(post)
        if primary["verdict"] != "insufficient_data":
            break
    seed_basis = f"{entry.get('ledger_id')}|{post['run_id']}"
    latest_reading = None
    if post is not after[-1]:
        newest = compare(after[-1])[1]
        latest_reading = {"run_id": after[-1]["run_id"], **{k: newest[k] for k in ("questions", "delta", "ci95")}}
    total_pre = sum(c["n"] for c in pre["cells"])
    scope_share = sum(c["n"] for c in pre_cells) / total_pre if total_pre else 0.0

    untargeted = None
    outside_pre, outside_post = _outside(pre["cells"], scopes), _outside(post["cells"], scopes)
    if basis == "targeted" and outside_pre and outside_post:
        u = match(outside_pre, outside_post, self_id, seed_basis=seed_basis + "|untargeted", n_bootstrap=n_bootstrap)
        untargeted = {k: u[k] for k in ("questions", "delta", "ci95", "verdict")}
        did, did_ci = difference(primary, u, seed_basis, n_bootstrap)
        if did is not None:
            untargeted["difference_in_differences"] = did
            untargeted["difference_ci95"] = did_ci

    # Placebo: consecutive earlier runs with no action in between.
    action_times = [t for o in (entry, *other_entries) if (t := parse_time(o.get("done_at"))) is not None]
    fired = pairs = 0
    placebo_scopes = scopes if basis == "targeted" else [{}]
    for a, b in pairwise(before):
        if any(parse_time(a["completed_at"]) < t <= parse_time(b["completed_at"]) for t in action_times):
            continue
        p = match(_scoped(a["cells"], placebo_scopes), _scoped(b["cells"], placebo_scopes), self_id,
                  seed_basis=f"placebo|{a['run_id']}|{b['run_id']}", n_bootstrap=n_bootstrap)
        if p["verdict"] == "insufficient_data":
            continue
        pairs += 1
        fired += p["verdict"] in ("rose_after", "fell_after")

    window_start, window_end = parse_time(pre["completed_at"]), parse_time(post["completed_at"])
    confounders = [
        o.get("ledger_id") for o in other_entries
        if o.get("ledger_id") != entry.get("ledger_id")
        and (t := parse_time(o.get("done_at"))) is not None and window_start < t <= window_end
        and scopes_overlap(scopes, list(o.get("scopes") or []))
    ]

    measured_overall = r6(primary["delta"] * scope_share) if primary["delta"] is not None else None
    prediction = dict(entry.get("prediction") or {})
    baseline = _baseline(entry, before, pre)
    status = primary["verdict"]
    if confounders and status != "insufficient_data":
        status = CONFOUNDED
    elif baseline == "reused" and status in ("rose_after", "leaning_up"):
        status = BASELINE_REUSED
    return {
        **base,
        "pre_run_id": pre["run_id"],
        "post_run_id": post["run_id"],
        "status": status,
        "basis": basis,
        "baseline": baseline,
        "latest_reading": latest_reading,
        "primary": {k: v for k, v in primary.items() if k != "per_question"},
        "targeted": {k: targeted[k] for k in ("questions", "delta", "ci95", "mde", "verdict")},
        "scope_share": r6(scope_share),
        "measured_overall": measured_overall,
        "untargeted": untargeted,
        "market_drift": market_drift(pre_cells, post_cells, competitor_ids),
        "placebo": {"pairs": pairs, "fired": fired, "rate": r6(fired / pairs) if pairs else None},
        "confounded_by": confounders,
        "prediction_check": {
            "expected_gain_vi": prediction.get("expected_gain_vi"),
            "measured_overall": measured_overall,
            "error": r6(measured_overall - prediction["expected_gain_vi"])
            if measured_overall is not None and prediction.get("expected_gain_vi") is not None else None,
        },
    }
