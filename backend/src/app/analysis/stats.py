"""Small statistics toolkit for metrics v2 — pure, stdlib only, deterministic.

- `percentile`: linear-interpolated percentile of a sorted list (same rule as Scorer v1).
- `derived_seed`: one reproducible RNG seed per (base seed, run/comparison, statistic), so
  recomputing any single number never depends on what else was computed first.
- `paired_summary`: the paired comparison used for "did it change?" — mean of per-question
  differences with the *wider* of a Student-t interval and a percentile bootstrap. With the
  few questions a brand has (often 4–17), the bootstrap alone undercovers; the t interval
  alone assumes normal differences. Taking the wider of the two is the conservative choice.
- `mde`: minimum detectable effect at 95% confidence / 80% power for the test actually used.
- `verdict`: maps an interval to the plain verdict vocabulary (never causal: "rose after").
"""

from __future__ import annotations

import hashlib
import math
import random
import statistics
from collections.abc import Sequence
from typing import Literal

Verdict = Literal[
    "rose_after",
    "leaning_up",
    "no_detectable_change",
    "leaning_down",
    "fell_after",
    "insufficient_data",
    "not_named",
]

# The textbook factor t(97.5%) + t(80%) still promises too much here: the test uses the wider of
# two intervals, and a real rise makes the answers themselves more variable (a naming rate going
# from 20% to 30% has a larger variance). 1.2 brings the simulated detection rate at the MDE to
# about 80% for 6-33 questions (tests/unit/analysis/test_matching.py, docs/METRICS_v2.md §11).
MDE_INFLATION = 1.2

MIN_MATCHED_QUESTIONS = 4
MIN_OVERLAP = 0.5

Z95 = 1.959964  # two-sided 95% quantile of the normal distribution

# Student-t quantiles (two-sided 95% -> 0.975, two-sided 80% -> 0.90) by degrees of freedom.
# Above 30 the next lower tabulated df is used, which is slightly conservative.
_T975 = {
    1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262,
    10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131, 16: 2.120, 17: 2.110,
    18: 2.101, 19: 2.093, 20: 2.086, 21: 2.080, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.060,
    26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042, 40: 2.021, 60: 2.000, 120: 1.980,
}
_T90 = {
    1: 3.078, 2: 1.886, 3: 1.638, 4: 1.533, 5: 1.476, 6: 1.440, 7: 1.415, 8: 1.397, 9: 1.383,
    10: 1.372, 11: 1.363, 12: 1.356, 13: 1.350, 14: 1.345, 15: 1.341, 16: 1.337, 17: 1.333,
    18: 1.330, 19: 1.328, 20: 1.325, 21: 1.323, 22: 1.321, 23: 1.319, 24: 1.318, 25: 1.316,
    26: 1.315, 27: 1.314, 28: 1.313, 29: 1.311, 30: 1.310, 40: 1.303, 60: 1.296, 120: 1.289,
}
# Two-sided 97.5% -> 0.9875: two comparisons made together, 95% sure of both (Bonferroni).
_T9875 = {
    1: 25.452, 2: 6.205, 3: 4.177, 4: 3.495, 5: 3.163, 6: 2.969, 7: 2.841, 8: 2.752, 9: 2.685,
    10: 2.634, 11: 2.593, 12: 2.560, 13: 2.533, 14: 2.510, 15: 2.490, 16: 2.473, 17: 2.458,
    18: 2.445, 19: 2.433, 20: 2.423, 21: 2.414, 22: 2.405, 23: 2.398, 24: 2.391, 25: 2.385,
    26: 2.379, 27: 2.373, 28: 2.368, 29: 2.364, 30: 2.360, 40: 2.329, 60: 2.299, 120: 2.270,
}
# One-sided 80% quantile: the power term of the MDE.
_T80_POWER = {
    1: 1.376, 2: 1.061, 3: 0.978, 4: 0.941, 5: 0.920, 6: 0.906, 7: 0.896, 8: 0.889, 9: 0.883,
    10: 0.879, 11: 0.876, 12: 0.873, 13: 0.870, 14: 0.868, 15: 0.866, 16: 0.865, 17: 0.863,
    18: 0.862, 19: 0.861, 20: 0.860, 21: 0.859, 22: 0.858, 23: 0.858, 24: 0.857, 25: 0.856,
    26: 0.856, 27: 0.855, 28: 0.855, 29: 0.854, 30: 0.854, 40: 0.851, 60: 0.848, 120: 0.845,
}


Level = Literal[97.5, 95, 80]


def t_quantile(df: int, level: Level) -> float:
    table = {97.5: _T9875, 95: _T975, 80: _T90}[level]
    if df < 1:
        return math.inf
    usable = [d for d in table if d <= df]
    return table[max(usable)]


def percentile(sorted_values: Sequence[float], pct: float) -> float:
    """Linear-interpolated percentile of an already-sorted list (0.0 when empty)."""
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return sorted_values[0]
    rank = (pct / 100) * (len(sorted_values) - 1)
    lower = int(rank)
    upper = min(lower + 1, len(sorted_values) - 1)
    frac = rank - lower
    return sorted_values[lower] + (sorted_values[upper] - sorted_values[lower]) * frac


def derived_seed(base_seed: int, basis: str, stat: str) -> int:
    digest = hashlib.sha256(f"{base_seed}|{basis}|{stat}".encode()).hexdigest()
    return int(digest[:16], 16)


def rng_for(base_seed: int, basis: str, stat: str) -> random.Random:
    return random.Random(derived_seed(base_seed, basis, stat))


def mde_factor(n: int, level: Level = 95) -> float | None:
    """MDE in standard errors for a paired comparison of n questions (3.6 at 17, 4.2 at 6)."""
    if n < 2:
        return None
    df = n - 1
    return MDE_INFLATION * (t_quantile(df, level) + _T80_POWER[max(d for d in _T80_POWER if d <= df)])


def mde(sd: float, n: int, level: Level = 95) -> float | None:
    """Smallest true change a paired comparison of n questions detects 80% of the time. None
    when the differences show no spread at all: nothing to estimate it from, not "0 points"."""
    factor = mde_factor(n, level)
    return None if factor is None or sd <= 0 else factor * sd / math.sqrt(n)


def wilson_upper(k: int, n: int) -> float:
    """Upper end of the two-sided 95% Wilson interval for k of n."""
    if n <= 0:
        return 1.0
    z = Z95
    p = k / n
    centre = p + z * z / (2 * n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return min(1.0, (centre + half) / (1 + z * z / n))


def r6(value: float | None) -> float | None:
    """Round to 6 decimals: stored numbers are identical across platforms and recomputes."""
    return None if value is None else round(value, 6)


def wilson_interval(share: float, n: int, z: float = Z95) -> tuple[float, float]:
    """Wilson score interval for a share. Stays inside [0, 1] and keeps a real width at 0% and
    100%, where the usual ± interval collapses to a point. `n` is the number of *independent*
    readings: pass the number of clusters (questions, or question × AI), not of answers, when
    answers repeat each other. With n = 0 nothing is known: [0, 1]."""
    if n <= 0:
        return 0.0, 1.0
    z2 = z * z
    centre = (share + z2 / (2 * n)) / (1 + z2 / n)
    half = z / (1 + z2 / n) * math.sqrt(share * (1 - share) / n + z2 / (4 * n * n))
    return max(0.0, centre - half), min(1.0, centre + half)


def paired_summary(diffs: Sequence[float], rng: random.Random, n_bootstrap: int) -> dict:
    """Mean of per-question differences with 95% and 80% intervals (wider of t and bootstrap)
    and the MDE implied by the observed spread."""
    n = len(diffs)
    if n == 0:
        return {"n": 0, "mean": None, "sd": None, "ci95": None, "ci80": None, "mde": None}
    mean = statistics.fmean(diffs)
    if n < 2:
        return {"n": 1, "mean": r6(mean), "sd": None, "ci95": None, "ci80": None, "mde": None}
    sd = statistics.stdev(diffs)
    se = sd / math.sqrt(n)
    boot = sorted(statistics.fmean(rng.choices(diffs, k=n)) for _ in range(n_bootstrap))

    def interval(level: Literal[95, 80]) -> list[float]:
        t = t_quantile(n - 1, level) * se
        tail = (100 - level) / 2
        lo = min(mean - t, percentile(boot, tail))
        hi = max(mean + t, percentile(boot, 100 - tail))
        return [r6(lo), r6(hi)]

    return {
        "n": n,
        "mean": r6(mean),
        "sd": r6(sd),
        "ci95": interval(95),
        "ci80": interval(80),
        "mde": r6(mde(sd, n)),
    }


def difference_ci95(a: Sequence[float], b: Sequence[float]) -> list[float] | None:
    """95% interval of mean(a) - mean(b) for two *different* sets of questions (unpooled
    variances, degrees of freedom of the smaller set: conservative)."""
    if len(a) < 2 or len(b) < 2:
        return None
    se = math.sqrt(statistics.variance(a) / len(a) + statistics.variance(b) / len(b))
    half = t_quantile(min(len(a), len(b)) - 1, 95) * se
    diff = statistics.fmean(a) - statistics.fmean(b)
    return [r6(diff - half), r6(diff + half)]


def verdict(summary: dict, *, overlap: float) -> Verdict:
    """Plain verdict for a paired comparison. Wording is deliberately non-causal."""
    if summary.get("n", 0) < MIN_MATCHED_QUESTIONS or overlap < MIN_OVERLAP or not summary.get("ci95"):
        return "insufficient_data"
    if summary.get("never_named"):
        return "not_named"
    lo95, hi95 = summary["ci95"]
    lo80, hi80 = summary["ci80"]
    if lo95 > 0:
        return "rose_after"
    if hi95 < 0:
        return "fell_after"
    if lo80 > 0:
        return "leaning_up"
    if hi80 < 0:
        return "leaning_down"
    return "no_detectable_change"
