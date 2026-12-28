"""One language check: ask the same questions in English, Hindi and Marathi, and compare how visible
the brand is in each (docs/METRICS_v2.md §15).

Separate from `runner.run_pipeline`: nothing here reaches the Visibility Index, the gaps or the
recommendations of a tracking run. The rules are in `app.analysis.language_gap`; the I/O is here.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any

from app import tracing
from app.analysis import language_gap
from app.analysis.mention_detector import detect_mentions
from app.analysis.stats import MIN_MATCHED_QUESTIONS
from app.analysis.visibility import MetricConfig
from app.brands.registry import SELF_ENTITY_ID, BrandConfig, get_brand
from app.collection.providers.synthetic_languages import SyntheticLanguageProvider
from app.collection.registry import LIVE_PROVIDER_IDS, available_providers, build_provider, provider_label
from app.collection.trace import LANGUAGE_CHECK, CallContext, traced_query
from app.collection.types import CollectionResult, LLMProvider, SamplingParams
from app.collection.usage import was_truncated
from app.orchestration import quota
from app.pipeline.asking import MIN_ANSWERED_SHARE, Ask, ProgressFn, ask_in_turn
from app.querysets import languages
from app.tracking.check_store import language_store

DEMO = "synthetic"
MAX_SAMPLES = 3
# Qwen's free tier cuts answers at 1,000 tokens. Devanagari needs about three times the tokens of
# English, so its Hindi and Marathi answers would lose names that its English ones keep.
NOT_OFFERED = frozenset({"qwen"})
LANGUAGE_NAMES = {"en": "English", "hi": "Hindi", "mr": "Marathi"}


class _Asker:
    """Lets `query_with_retry` drive the provider, with every attempt in the request log."""

    def __init__(self, provider: LLMProvider, provider_id: str, context: CallContext):
        self._provider, self._provider_id, self._context = provider, provider_id, context
        self._attempt = 0

    def query(self, prompt: str, params: SamplingParams) -> CollectionResult:
        self._attempt += 1
        return traced_query(self._provider, self._provider_id, prompt, params, self._context, attempt=self._attempt)

    def pace_seconds(self, prompt: str, params: SamplingParams) -> float:
        pace = getattr(self._provider, "pace_seconds", None)
        return pace(prompt, params) if pace else 0.0


def services() -> list[dict[str, Any]]:
    """The AIs that can be asked: practice data first, then the real ones, set up or not."""
    return [
        {"provider_id": p.provider_id, "label": p.label, "configured": p.configured, "live": p.kind == "live"}
        for p in sorted(available_providers(), key=lambda p: p.provider_id != DEMO)
        if p.provider_id == DEMO or (p.kind == "live" and p.provider_id not in NOT_OFFERED)
    ]


def why_not(brand: BrandConfig, provider_id: str, samples: int) -> str | None:
    """Why this check can't start now, or None. ValueError for an unknown provider."""
    service = next((s for s in services() if s["provider_id"] == provider_id), None)
    if service is None:
        raise ValueError(f"{provider_label(provider_id)} can't be used for a language check")
    if not 1 <= samples <= MAX_SAMPLES:
        return f"Each question can be asked 1 to {MAX_SAMPLES} times"
    if not service["configured"]:
        return f"{service['label']} needs its key in .env.local"
    if not languages.names(brand)[SELF_ENTITY_ID]:
        return f"Add the name of {brand.name} in Devanagari letters first, or Hindi and Marathi answers can't be checked for it"
    ready = len(languages.concepts(brand))
    if ready < MIN_MATCHED_QUESTIONS:
        return f"At least {MIN_MATCHED_QUESTIONS} questions need a Hindi and a Marathi version; {ready} have both"
    limit = quota.daily_request_limit(provider_id) if service["live"] else None
    if limit is not None:
        needed = ready * samples * len(language_gap.LANGUAGES)
        left = max(0, limit - quota.sent_today([provider_id], datetime.now(UTC))[provider_id])
        if needed > left:
            return f"This check needs {needed} requests, but only {left} of today's {limit} are left for {service['label']}"
    return None


@tracing.traced("check.language")
def run_language_check(
    brand_key: str,
    *,
    provider_id: str = DEMO,
    samples: int = 1,
    on_progress: ProgressFn | None = None,
    provider: LLMProvider | None = None,
) -> dict:
    """Run, save and return one check. KeyError for an unknown brand, ValueError when it can't start,
    RuntimeError when nothing was answered (nothing is saved). `provider` replaces the real one in
    tests. `on_progress` may raise to cancel; then nothing is saved."""
    brand = get_brand(brand_key)
    if reason := why_not(brand, provider_id, samples):
        raise ValueError(reason)
    live = provider_id in LIVE_PROVIDER_IDS
    setup = languages.get(brand)
    concepts = languages.concepts(brand)
    table = languages.alias_table(brand)
    if provider is None:
        provider = build_provider(provider_id) if live else SyntheticLanguageProvider(
            brand, languages.names(brand), {text: lang for c in concepts for lang, text in c.texts.items()}, table
        )
    check_id = f"lang-{uuid.uuid4().hex[:12]}"
    created_at = datetime.now(UTC).isoformat()

    # All three versions of a question together, starting with a different language each time: a check
    # cut short still has whole sets, and no language always goes first.
    order = language_gap.LANGUAGES
    steps = [
        (sample, i, concept, order[(i + sample + k) % len(order)])
        for sample in range(samples) for i, concept in enumerate(concepts) for k in range(len(order))
    ]
    asked, failed, stopped = ask_in_turn(
        [
            Ask(f"Asking question {i + 1} of {len(concepts)} in {LANGUAGE_NAMES[lang]}", concept.texts[lang],
                _Asker(provider, provider_id, CallContext(LANGUAGE_CHECK, brand_key, check_id, f"q{i}-{lang}", sample)))
            for sample, i, concept, lang in steps
        ],
        on_progress or (lambda *_: None),
    )
    if not asked:
        raise RuntimeError("No question was answered: " + (stopped or "every request failed"))

    answers = []
    for position, result in asked:
        sample, i, concept, lang = steps[position]
        answers.append({
            "observation_id": f"{provider_id}:q{i}-{lang}-s{sample}",
            "query_id": f"q{i}-{lang}",
            "concept_id": concept.concept_id,
            "language": lang,
            "query_text": concept.texts[lang],
            "intent_type": concept.intent_type,
            "provider_id": provider_id,
            "model_version": result.model_version or provider_id,
            "response_text": result.payload,
            "scored": True,  # asked without naming the brand
            "mentions": [asdict(m) for m in detect_mentions(result.payload, table)],
            "truncated": was_truncated(result.raw_meta),
        })

    config = MetricConfig()
    unapproved = {
        q["concept_id"]: [lang for lang in languages.TRANSLATED if not q[lang]["approved"]] for q in setup["questions"]
    }
    with tracing.span("analysis.language_compare", {"check.id": check_id, "count.answers": len(answers)}):
        comparison = language_gap.compare(
            answers, table, SELF_ENTITY_ID, brand.competitor_ids(), simulated=not live, config=config
        )
    record = {
        "check_id": check_id,
        "brand_key": brand_key,
        "created_at": created_at,
        "completed_at": datetime.now(UTC).isoformat(),
        "status": "completed" if len(answers) >= MIN_ANSWERED_SHARE * len(steps) and not stopped else "partial",
        "stopped_early": stopped,
        "data_origin": "live" if live else "synthetic",
        "provider_id": provider_id,
        "provider_label": provider_label(provider_id),
        "model_versions": sorted({a["model_version"] for a in answers}),
        "method_version": language_gap.METHOD_VERSION,
        "metric_config_hash": config.config_hash(),
        "alias_table": [a.as_row() for a in table],
        "entities": brand.entity_names(),
        "samples": samples,
        "questions": [
            {"concept_id": c.concept_id, "texts": c.texts, "unapproved": unapproved[c.concept_id]} for c in concepts
        ],
        "counts": {
            "asked": len(steps),
            "answers": len(answers),
            "failed": failed,
            "unapproved_translations": sum(len(unapproved[c.concept_id]) for c in concepts),
            "questions_left_out": len(setup["questions"]) - len(concepts),
        },
        **comparison,
    }
    language_store.save(record, answers)
    return record
