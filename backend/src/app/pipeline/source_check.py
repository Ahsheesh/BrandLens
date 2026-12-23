"""One source check (the Source Map): ask a brand's scored questions with web search on, read the
pages the answers cite, and rank those pages by how often they are used.

Kept apart from `runner.run_pipeline` on purpose: tracking runs keep search off (DESIGN §7,
decision 14), so nothing here reaches the Visibility Index. The analysis steps it calls are pure;
the I/O (AI requests, page reads, storage) is here.
"""

from __future__ import annotations

import math
import uuid
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Any, Protocol

from app.analysis.gap_detector import MIN_SOURCE_QUESTIONS, source_gaps
from app.analysis.mention_detector import detect_mentions
from app.analysis.source_map import (
    METHOD_VERSION,
    CitedAnswer,
    PageFacts,
    build_source_map,
)
from app.analysis.visibility import (
    MetricConfig,
    build_cells,
    place_answer,
    question_key,
)
from app.brands.registry import SELF_ENTITY_ID, BrandConfig, get_brand
from app.collection.retry import query_with_retry
from app.collection.sources import web_search
from app.collection.sources.demo_web import DemoReader, DemoSearch
from app.collection.sources.page_reader import PageReader, PageResult
from app.collection.sources.page_text import visible_text
from app.collection.trace import SOURCE_CHECK, CallContext
from app.collection.types import QuotaExhausted, SamplingParams
from app.orchestration import quota
from app.pipeline.runner import GIVE_UP_AFTER_CONSECUTIVE_FAILURES, _short_error
from app.querysets import custom as question_sets
from app.recommendation.engine import recommend_detailed
from app.tracking import source_store

ProgressFn = Callable[[str, int, int], None]

MAX_SAMPLES = 3
MAX_PAGES_READ = 60  # the most-cited ones; the rest are shown as not read
PAGE_WORKERS = 4
EXCERPT_CHARS = 160
MIN_ANSWERED_SHARE = 0.5  # below this the check is saved but marked partial


class _Reader(Protocol):
    def read(self, url: str) -> PageResult: ...


class _Asker:
    """Lets `query_with_retry` drive a search provider: pacing, retries and quota handling."""

    def __init__(self, provider: web_search.SearchProvider, context: CallContext):
        self._provider = provider
        self._context = context
        self._attempt = 0

    def query(self, prompt: str, _params: SamplingParams) -> web_search.SearchAnswer:
        self._attempt += 1
        return self._provider.ask(prompt, self._context, attempt=self._attempt)

    def pace_seconds(self, _prompt: str, _params: SamplingParams) -> float:
        return self._provider.pace_seconds()


def question_count(brand: BrandConfig) -> int:
    return question_sets.get_questions(brand)["scored_count"]


def why_not(brand: BrandConfig, provider_id: str, samples: int) -> str | None:
    """Why this check can't start now, or None. ValueError for an unknown provider."""
    service = web_search.service(provider_id)
    if not 1 <= samples <= MAX_SAMPLES:
        return f"Each question can be asked 1 to {MAX_SAMPLES} times"
    if not web_search.is_configured(service):
        return f"{service.label} needs {' and '.join(k.upper() for k in service.keys)} in .env.local"
    questions = question_count(brand)
    if not questions:
        return f"{brand.name} has no enabled questions that can be scored"
    if service.account and (limit := quota.daily_request_limit(service.account)) is not None:
        needed = questions * samples
        left = max(0, limit - quota.sent_today([service.account], datetime.now(UTC))[service.account])
        if needed > left:
            return f"This check needs {needed} requests, but only {left} of today's {limit} are left for {service.label}"
    return None


def run_source_check(
    brand_key: str,
    *,
    provider_id: str = web_search.DEMO,
    samples: int = 1,
    on_progress: ProgressFn | None = None,
    provider: web_search.SearchProvider | None = None,
    reader: _Reader | None = None,
) -> dict:
    """Run, save and return one check. KeyError for an unknown brand, ValueError when it can't
    start, RuntimeError when no question was answered (nothing is saved). `provider` and `reader`
    replace the real ones in tests. `on_progress` may raise to cancel; then nothing is saved."""
    brand = get_brand(brand_key)
    if reason := why_not(brand, provider_id, samples):
        raise ValueError(reason)
    demo = provider_id == web_search.DEMO
    if provider is None:
        city = next(iter(brand.params.cities), None)
        provider = _demo_search(brand) if demo else web_search.build(provider_id, city=city)
    reader = reader or (DemoReader(brand) if demo else PageReader())
    progress = on_progress or (lambda *_: None)
    check_id = f"src-{uuid.uuid4().hex[:12]}"
    created_at = datetime.now(UTC).isoformat()

    alias_table = brand.alias_table()
    query_set, queries, _ = question_sets.build_query_set(brand)
    answers, failed, stopped_early = _ask_all(brand, provider, queries, samples, check_id, progress)
    if not answers:
        raise RuntimeError("No question was answered: " + (stopped_early or "every request failed"))

    urls: dict[str, str] = {}  # page id -> its address
    titles: dict[str, str] = {}
    used: Counter[str] = Counter()
    for answer in answers:
        for citation in answer["citations"]:
            pid = citation["page_id"]
            urls.setdefault(pid, web_search.clean_url(citation["url"]))
            if citation["title"]:
                titles.setdefault(pid, citation["title"])
        used.update({c["page_id"] for c in answer["citations"]})
    to_read = [pid for pid, _ in sorted(used.items(), key=lambda kv: (-kv[1], kv[0]))[:MAX_PAGES_READ]]

    details: dict[str, dict] = {}
    asked = len(queries) * samples
    with ThreadPoolExecutor(max_workers=PAGE_WORKERS) as pool:
        jobs = {pid: pool.submit(reader.read, urls[pid]) for pid in to_read}
        try:
            for i, (pid, job) in enumerate(jobs.items(), 1):
                details[pid] = _page_details(job.result(), alias_table)
                progress(f"Reading cited pages ({i} of {len(jobs)})", asked + i, asked + len(jobs))
        except BaseException:
            pool.shutdown(wait=False, cancel_futures=True)
            raise
    for pid in urls:
        details.setdefault(pid, {"read_status": "not_read"})

    rows, source_pages = build_source_map(
        [CitedAnswer(a["observation_id"], question_key(a["query_text"]), frozenset(c["page_id"] for c in a["citations"]))
         for a in answers],
        {pid: PageFacts(pid, urls[pid], d["read_status"] == "ok", not d.get("truncated"),
                        SELF_ENTITY_ID in d.get("entities", ()),
                        tuple(e for e in d.get("entities", ()) if e != SELF_ENTITY_ID)) for pid, d in details.items()},
        alias_table,
        MIN_SOURCE_QUESTIONS,
    )
    gaps = source_gaps(source_pages)
    names = brand.entity_names()
    recommendations = recommend_detailed(
        gaps, [], SELF_ENTITY_ID, brand.competitor_ids(), entity_names=names, max_recommendations=len(gaps),
    ).passed
    gap_of = {g.detail["page_id"]: g.gap_id for g in gaps}
    recommendation_of = {r.gap_id: r.recommendation_id for r in recommendations}  # one action per source gap
    pages = []
    for row in rows:
        pid = row["page_id"]
        detail = {k: v for k, v in details[pid].items() if k != "entities"}
        gap_id = gap_of.get(pid)
        pages.append({
            **row, "url": urls[pid], **detail, "title": detail.get("title") or titles.get(pid, ""),
            "gap_id": gap_id, "recommendation_id": recommendation_of.get(gap_id),
        })

    config = MetricConfig()
    cells = build_cells([place_answer(a, alias_table, config) for a in answers], SELF_ENTITY_ID, brand.competitor_ids())
    record = {
        "check_id": check_id,
        "brand_key": brand.brand_key,
        "created_at": created_at,
        "completed_at": datetime.now(UTC).isoformat(),
        "status": "completed" if len(answers) >= MIN_ANSWERED_SHARE * asked and not stopped_early else "partial",
        "stopped_early": stopped_early,
        "data_origin": "synthetic" if demo else "live",
        "provider_id": provider_id,
        "provider_label": web_search.service(provider_id).label,
        "provider_tested": demo or provider_id in web_search.TESTED,
        "model_versions": sorted({a["model_version"] for a in answers}),
        "search_mode": "on",
        "method_version": METHOD_VERSION,
        "metric_config_hash": config.config_hash(),
        "query_set_content_hash": query_set.content_hash,
        "entities": names,
        "samples": samples,
        "counts": {
            "questions_asked": len(queries),
            "questions_answered": len({question_key(a["query_text"]) for a in answers}),
            "answers": len(answers),
            "failed": failed,
            "answers_that_searched": sum(a["searches"] > 0 for a in answers),
            "answers_with_pages": sum(bool(a["citations"]) for a in answers),
            "answers_with_unmapped_marks": sum(a["unmapped_markers"] > 0 for a in answers),
        },
        "pages": pages,
        "gaps": [asdict(g) for g in gaps],
        "recommendations": [asdict(r) for r in recommendations],
        "cells": cells,
    }
    source_store.save(record, answers)
    return record


def _demo_search(brand: BrandConfig) -> DemoSearch:
    from app.tracking import experiments

    lift = experiments.practice_lift(brand.brand_key, experiments.WEB)
    if lift is None:
        return DemoSearch(brand)
    return DemoSearch(brand, listed_on=lift["page"]["page_id"], listed_for=lift["targets"])


def _ask_all(
    brand: BrandConfig, provider: web_search.SearchProvider, queries: list, samples: int, check_id: str, progress: ProgressFn
) -> tuple[list[dict], int, str | None]:
    """(answers, failed requests, why it stopped before the last question or None)."""
    alias_table = brand.alias_table()
    total = len(queries) * samples
    answers: list[dict] = []
    failed = in_a_row = done = 0
    # Every question once, then again: a check cut short still covers as many questions as it can.
    for sample in range(samples):
        for index, query in enumerate(queries):
            status = [f"Asking question {index + 1} of {len(queries)}"]

            def should_stop(status: list[str] = status, done: int = done) -> bool:
                progress(status[0], done, total)  # raises when the check was cancelled
                return False

            def on_wait(_seconds: float, reason: str, status: list[str] = status) -> None:
                status[0] = f"{status[0].split(' (')[0]} ({reason})"

            asker = _Asker(provider, CallContext(SOURCE_CHECK, brand.brand_key, check_id, f"q{index}", sample))
            try:
                answer = query_with_retry(asker, query.text, SamplingParams(), should_stop=should_stop, on_wait=on_wait)
            except Exception as exc:
                if getattr(exc, "discard_answers", False):  # cancelled
                    raise
                failed += 1
                in_a_row += 1
                done += 1
                if isinstance(exc, QuotaExhausted) or in_a_row >= GIVE_UP_AFTER_CONSECUTIVE_FAILURES:
                    return answers, failed, _short_error(exc)
                continue
            in_a_row = 0
            done += 1
            answers.append(_stored_answer(answer, query, f"q{index}", sample, provider.provider_id, alias_table))
    progress("Reading cited pages", total, total)
    return answers, failed, None


def _stored_answer(
    answer: web_search.SearchAnswer, query: Any, query_id: str, sample: int, provider_id: str, alias_table: tuple
) -> dict:
    """The same fields as a tracking run's raw observation, plus what the search did."""
    return {
        "observation_id": f"{provider_id}:{query_id}-s{sample}",
        "query_id": query_id,
        "query_text": query.text,
        "intent_type": query.intent_type,
        "provider_id": provider_id,
        "model_version": answer.model_version or provider_id,
        "response_text": answer.text,
        "scored": True,  # asked without naming the brand
        "mentions": [asdict(m) for m in detect_mentions(answer.text, alias_table)],
        "truncated": answer.truncated,
        "searches": answer.searches,
        "search_errors": list(answer.search_errors),
        "unmapped_markers": answer.unmapped_markers,
        "citations": [
            {"page_id": web_search.page_id(web_search.canonical_url(c.url)), "url": c.url, "title": c.title,
             "start": c.start, "end": c.end}
            for c in answer.citations
        ],
    }


def _page_details(page: PageResult, alias_table: tuple) -> dict:
    """What is kept from one read: which tracked names it has and a short excerpt, not the page."""
    base = {"read_status": page.status, "http_status": page.http_status, "read_at": datetime.now(UTC).isoformat()}
    if page.status != "ok":
        return base
    title, text = visible_text(page.html)
    mentions = detect_mentions(text, alias_table)
    rival = next((m for m in mentions if m.entity_kind == "competitor"), None)
    return {
        **base,
        "title": title[:200],
        "truncated": page.truncated,
        "entities": [m.entity_id for m in mentions],
        "excerpt": _excerpt(text, rival.char_start, rival.char_end) if rival else "",
    }


def _excerpt(text: str, start: int, end: int) -> str:
    """The words around the first rival named, as proof of what the page says."""
    room = max(0, EXCERPT_CHARS - (end - start))
    left = max(0, start - math.floor(room / 3))
    if left:  # start at a whole word
        left = text.find(" ", left, start) + 1 or start
    right = min(len(text), end + room - (start - left))
    piece = " ".join(text[left:right].split())
    return ("…" if left else "") + piece + ("…" if right < len(text) else "")
