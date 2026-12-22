"""Measure the error rates of the matched comparison and the headline interval on simulated runs.

Prints the simulation figures quoted in docs/04-evaluation.md. No API keys, network or stored data:
it invents brands with known naming rates, "runs" them, and counts how often the real analysis
functions reach the right answer. Seeded, so the output is the same every time.

Run (about 10 seconds):
    uv run python scripts/simulate_error_rates.py
    uv run python scripts/simulate_error_rates.py --trials 500   # quicker, noisier
"""

from __future__ import annotations

import argparse
import math
import random
import statistics
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from app.analysis.matching import match
from app.analysis.stats import MDE_FACTOR, paired_summary
from app.analysis.visibility import MetricConfig, visibility_metrics

QUESTIONS = 17  # what a pilot brand has
PROVIDERS = ("a", "b")
SAMPLES = 3
WEIGHT = 0.5  # every mention sits at slot 3, so VI = 50 x naming rate
N_BOOTSTRAP = 300

# How often each question names the brand.
BRANDS = {
    "mixed": lambda rng: [rng.uniform(0.0, 0.5) for _ in range(QUESTIONS)],
    "rarely named": lambda rng: [rng.uniform(0.1, 0.5) if i < 4 else 0.02 for i in range(QUESTIONS)],
}


def simulate_run(rates: list[float], rng: random.Random, lift: float = 0.0) -> list[dict]:
    cells = []
    for i, p in enumerate(rates):
        for provider in PROVIDERS:
            named = sum(rng.random() < min(1.0, p + lift) for _ in range(SAMPLES))
            cells.append({
                "q": f"q{i:02d}", "provider": provider, "model": provider, "intent": "local",
                "n": SAMPLES, "answered": SAMPLES, "excluded": [],
                "e": {"self": [WEIGHT * named, WEIGHT * WEIGHT * named, named, 0]}, "h2h": {},
            })
    return cells


def false_alarms(brand: str, trials: int) -> str:
    """Two runs of an unchanged brand: any verdict of change is wrong."""
    rng = random.Random(1)
    seen: Counter[str] = Counter()
    for t in range(trials):
        rates = BRANDS[brand](rng)
        before, after = simulate_run(rates, rng), simulate_run(rates, rng)
        seen[match(before, after, "self", seed_basis=str(t), n_bootstrap=N_BOOTSTRAP)["verdict"]] += 1
    firm = seen["rose_after"] + seen["fell_after"]
    leaning = seen["leaning_up"] + seen["leaning_down"]
    return f"false alarms, {brand} brand: rose/fell {firm / trials:.1%}, leaning {leaning / trials:.1%}"


def power_on_runs(multiple: float, trials: int) -> str:
    """A real rise of `multiple` x the MDE implied by the simulated brand's true answer noise."""
    rng = random.Random(int(multiple * 100))
    detected = 0
    answers = len(PROVIDERS) * SAMPLES
    for t in range(trials):
        rates = [rng.uniform(0.0, 0.4) for _ in range(QUESTIONS)]
        variance = statistics.fmean(2 * (100 * WEIGHT) ** 2 * p * (1 - p) / answers for p in rates)
        rise = multiple * MDE_FACTOR * math.sqrt(variance / QUESTIONS)
        before, after = simulate_run(rates, rng), simulate_run(rates, rng, rise / (100 * WEIGHT))
        result = match(before, after, "self", seed_basis=str(t), n_bootstrap=N_BOOTSTRAP)
        detected += result["verdict"] == "rose_after"
    return f"power, simulated runs, rise of {multiple:g} x MDE: {detected / trials:.1%}"


def power_ideal(questions: int, multiple: float, trials: int) -> str:
    """The same test on normal differences whose spread is known exactly: the formula's best case."""
    rng = random.Random(questions)
    rise = multiple * MDE_FACTOR / math.sqrt(questions)
    detected = 0
    for _ in range(trials):
        diffs = [rng.gauss(rise, 1.0) for _ in range(questions)]
        detected += paired_summary(diffs, rng, N_BOOTSTRAP)["ci95"][0] > 0
    return f"power, ideal differences, {questions} questions, rise of {multiple:g} x MDE: {detected / trials:.1%}"


def interval_coverage(brand: str, trials: int) -> str:
    """How often the headline 95% interval contains the brand's true index.

    "these questions": the truth for exactly the questions asked. "all such questions": the truth
    over the whole population the questions were drawn from, which is the harder target."""
    rng = random.Random(2)
    pool = [r for _ in range(2000) for r in BRANDS[brand](rng)]
    population = 100 * WEIGHT * statistics.fmean(pool)
    cfg = MetricConfig(n_bootstrap=N_BOOTSTRAP)
    asked = everywhere = 0
    for t in range(trials):
        rates = rng.choices(pool, k=QUESTIONS)
        entity = visibility_metrics(simulate_run(rates, rng), {}, "self", frozenset(), cfg, str(t))["entities"]["self"]
        low, high = entity["ci"]
        asked += low <= 100 * WEIGHT * statistics.fmean(rates) <= high
        everywhere += low <= population <= high
    return (f"95% interval contains the truth, {brand} brand: these questions {asked / trials:.1%}, "
            f"all such questions {everywhere / trials:.1%}")


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--trials", type=int, default=3000, help="simulated comparisons per figure (default 3000)")
    trials = parser.parse_args().trials
    if trials < 1:
        parser.error("--trials must be at least 1")
    print(f"{QUESTIONS} questions x {len(PROVIDERS)} AIs x {SAMPLES} answers, {trials} trials per figure")
    with ProcessPoolExecutor() as pool:
        jobs = [
            *(pool.submit(false_alarms, brand, trials) for brand in BRANDS),
            *(pool.submit(power_on_runs, multiple, trials) for multiple in (1, 1.25, 1.5)),
            *(pool.submit(power_ideal, n, 1, trials) for n in (4, 8, 17)),
            *(pool.submit(interval_coverage, brand, trials) for brand in BRANDS),
        ]
        for job in jobs:
            print(job.result())
    return 0


if __name__ == "__main__":
    sys.exit(main())
