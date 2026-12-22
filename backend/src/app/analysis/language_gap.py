"""Language gap — pure, deterministic (docs/METRICS_v2.md §15).

The same question is asked in English, Hindi and Marathi. Each question answered in both languages
gives one difference (visibility in that language minus visibility in English, in points), and the
language's gap is the mean of those differences. Hindi and Marathi are both compared with English,
so each range is 97.5%: together they are right at least 95% of the time.

These figures come from a language check only. They never reach the Visibility Index.
"""

from __future__ import annotations

import math
import re
from collections.abc import Collection, Mapping, Sequence
from dataclasses import replace

from app.analysis.matching import match
from app.analysis.stats import (
    MIN_MATCHED_QUESTIONS,
    mde,
    percentile,
    r6,
    rng_for,
    t_quantile,
    wilson_interval,
)
from app.analysis.types import EntityAlias
from app.analysis.visibility import MetricConfig, build_cells, place_answer

METHOD_VERSION = "language-gap-v1"
BASE = "en"
LANGUAGES = ("en", "hi", "mr")
LEVEL = 97.5
N_BOOTSTRAP = 4000  # the 1.25th percentile needs more resamples than the usual 1,000
DEFAULT_BASE_SEED = 20261222

# Languages whose brand detection was checked against hand-labelled real answers (docs/
# DETECTOR_VALIDATION.md). Until a language is here, a check of real AI answers shows its counts and
# range but no verdict: missed names would look exactly like a language gap.
VALIDATED_LANGUAGES: frozenset[str] = frozenset()

_DEVANAGARI = re.compile("[\u0900-\u0963\u0966-\u097f]+")
_LATIN_WORD = re.compile(r"[A-Za-z]{2,}")
# Common short words found in one of the two languages and not in the other.
_HINDI = frozenset("है हैं और के में को से यह लिए नहीं भी सकते हो".split())
_MARATHI = frozenset("आहे आहेत आणि तुम्ही साठी किंवा नाही मध्ये येथे तसेच असेल करू शकता आपण".split())


def answer_language(text: str) -> str:
    """"en", "hi", "mr", or "unclear". Which language an answer is written in, judged by script and
    then by common words. Names and dish names are often in the other script, so the larger share wins."""
    words = _DEVANAGARI.findall(text)
    latin = len(_LATIN_WORD.findall(text))
    if not words and not latin:
        return "unclear"
    if latin > len(words):
        return "en"
    hindi, marathi = sum(w in _HINDI for w in words), sum(w in _MARATHI for w in words)
    if hindi == marathi:
        return "unclear"
    return "hi" if hindi > marathi else "mr"


def contrast(diffs: Sequence[float], *, never_named: bool, seed_basis: str, base_seed: int = DEFAULT_BASE_SEED) -> dict:
    """Mean difference with its 97.5% range (the wider of a t interval and a bootstrap, as in
    `stats.paired_summary`) and the smallest difference the check could have detected."""
    n = len(diffs)
    mean = math.fsum(diffs) / n if n else None
    out = {"questions": n, "delta": r6(mean), "sd": None, "ci": None, "mde": None}
    if n < MIN_MATCHED_QUESTIONS:
        return {**out, "verdict": "insufficient_data"}
    sd = math.sqrt(math.fsum((d - mean) ** 2 for d in diffs) / (n - 1))
    if never_named or r6(sd) == 0:
        # Every question gave the same difference, which says nothing about precision. Rule of three
        # at this level: up to -ln(0.025)/n of all questions could still behave differently.
        bound = -100 * math.log(1 - LEVEL / 100) / n
        low, high = max(-100.0, mean - bound), min(100.0, mean + bound)
        verdict = "not_named" if never_named else "lower" if high < 0 else "higher" if low > 0 else "no_clear_difference"
        return {**out, "ci": [r6(low), r6(high)], "verdict": verdict}
    half = t_quantile(n - 1, LEVEL) * sd / math.sqrt(n)
    rng = rng_for(base_seed, seed_basis, "language_gap")
    boot = sorted(math.fsum(rng.choices(diffs, k=n)) / n for _ in range(N_BOOTSTRAP))
    tail = (100 - LEVEL) / 2
    low = min(mean - half, percentile(boot, tail))
    high = max(mean + half, percentile(boot, 100 - tail))
    verdict = "lower" if high < 0 else "higher" if low > 0 else "no_clear_difference"
    return {**out, "sd": r6(sd), "ci": [r6(low), r6(high)], "mde": r6(mde(sd, n, LEVEL)), "verdict": verdict}


def compare(
    answers: Sequence[Mapping],
    alias_table: tuple[EntityAlias, ...],
    self_id: str,
    competitor_ids: Collection[str],
    *,
    simulated: bool,
    config: MetricConfig | None = None,
) -> dict:
    """{"languages": {lang: counts}, "contrasts": [one per language other than English]} for one
    check's stored answers. Each answer has `language` and `concept_id` (the English question it is
    a version of); the versions of one question are paired by that id."""
    config = config or MetricConfig()
    ids = frozenset(competitor_ids)
    cells: dict[str, list[dict]] = {}
    languages: dict[str, dict] = {}
    for lang in LANGUAGES:
        mine = [a for a in answers if a["language"] == lang]
        placed = [replace(place_answer(a, alias_table, config), question=a["concept_id"]) for a in mine]
        cells[lang] = build_cells(placed, self_id, ids, config)
        questions = {a["concept_id"] for a in mine}
        entities = {}
        for eid in (self_id, *sorted(ids)):
            could = [p for p in placed if eid not in p.excluded]  # its own name was not in the question
            named = sum(eid in p.placements for p in could)
            share = named / len(could) if could else None
            low, high = wilson_interval(share or 0.0, len({p.question for p in could}))
            entities[eid] = {"answers": len(could), "named": named, "share": r6(share), "ci95": [r6(low), r6(high)]}
        written = [answer_language(a["response_text"]) for a in mine]
        languages[lang] = {
            "answers": len(mine),
            "questions": len(questions),
            "entities": entities,
            "in_another_language": sum(w not in (lang, "unclear") for w in written),
            "cut_short": sum(bool(a.get("truncated")) for a in mine),
        }

    contrasts = []
    for lang in LANGUAGES[1:]:
        # Pairs only within the same AI and model version.
        pairs = match(cells[BASE], cells[lang], self_id, n_bootstrap=1)
        per_question = pairs["per_question"]
        diffs = [per_question[q]["after"] - per_question[q]["before"] for q in sorted(per_question)]
        never = not pairs["before"]["presence"] and not pairs["after"]["presence"]
        basis = "|".join(sorted(a["observation_id"] for a in answers if a["language"] in (BASE, lang)))
        row = contrast(diffs, never_named=never, seed_basis=basis)
        validated = simulated or {BASE, lang} <= VALIDATED_LANGUAGES
        contrasts.append({
            "language": lang, "base": BASE, "level": LEVEL,
            "visibility_base": pairs["vi_before"], "visibility": pairs["vi_after"],
            **row,
            "verdict": row["verdict"] if validated or row["verdict"] in ("insufficient_data", "not_named") else "not_validated",
            "per_question": [
                {"concept_id": q, "base": per_question[q]["before"], "language": per_question[q]["after"]}
                for q in sorted(per_question)
            ],
        })
    return {"languages": languages, "contrasts": contrasts}
