"""End-to-end tracking pipeline (CONTRACT §4) — shared by the CLI and the HTTP API.

brand config -> frozen query set -> unprompted subset -> provider × query × sample
collection (with retry) -> MentionDetector -> Scorer -> GapDetector -> recommendation
engine -> snapshot record -> store (app.tracking.store).

Each answer is journalled as it arrives (app.tracking.journal), so a crash before scoring does
not lose it, and every request is logged (app.collection.trace). The analysis steps it calls stay
pure (CLAUDE.md); all I/O lives here.
"""

from __future__ import annotations

import math
import random
import re
import threading
import time
import uuid
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from datetime import UTC, datetime

import httpx

from app import paths, tracing
from app.analysis.gap_detector import detect_gaps
from app.analysis.mention_detector import detect_mentions
from app.analysis.scorer import DEFAULT_BOOTSTRAP_SEED, score
from app.analysis.summary import mention_summary
from app.analysis.truth_check import check_run
from app.analysis.types import DetectionConfig, EntityMention, Observation
from app.brands import facts as facts_store
from app.brands.registry import SELF_ENTITY_ID, BrandConfig, get_brand
from app.collection.trace import RUN, CallContext, traced_query
from app.collection.types import QuotaExhausted, SamplingParams
from app.collection.usage import normalize_usage, tally_answers, was_truncated
from app.querysets import custom as question_sets
from app.querysets.generator import Query
from app.tracking import journal, store
from app.tracking.snapshot import OFFLINE_PROVIDERS, build_snapshot

ProgressFn = Callable[[str, int, int], None]  # (message, done, total)
ProviderFn = Callable[[dict], None]  # {provider_id, label, done, total, succeeded, failed, state, note, wait_seconds}
SkipFn = Callable[[str], bool]  # provider_id -> True when that provider (or everything) should be skipped

_BOOTSTRAP_SEED = DEFAULT_BOOTSTRAP_SEED
_BOOTSTRAP_ITERATIONS = 1000


GIVE_UP_AFTER_CONSECUTIVE_FAILURES = 3
# A provider that has gone this long without a successful answer while it keeps failing or
# waiting on retries (rate limit) is skipped, so the run finishes with the other providers.
AUTO_SKIP_AFTER_SECONDS = 120

_now = time.monotonic  # module-level so tests can drive a fake clock


class _Progress:
    """Thread-safe call counter that forwards to the caller's on_progress / on_provider."""

    def __init__(self, total: int, on_progress: ProgressFn | None, on_provider: ProviderFn | None = None):
        self.total = total
        self.done = 0
        self._fn = on_progress
        self._provider_fn = on_provider
        self._lock = threading.Lock()

    def step(self, message: str, n: int = 1) -> None:
        with self._lock:
            self.done += n
            if self._fn is not None:
                self._fn(message, self.done, self.total)

    def note(self, message: str) -> None:
        with self._lock:
            if self._fn is not None:
                self._fn(message, self.done, self.total)

    def provider(self, payload: dict) -> None:
        with self._lock:
            if self._provider_fn is not None:
                self._provider_fn(dict(payload))


def _label(provider_id: str) -> str:
    # Imported at call time so a stand-in registry (tests) is picked up.
    from app.collection.registry import provider_label

    return provider_label(provider_id)


def _duration(seconds: float, *, short: bool = False) -> str:
    if seconds >= 60 and seconds % 60 == 0:
        minutes = int(seconds // 60)
        return f"{minutes} min" if short else _plural(minutes, "minute")
    return f"{seconds:.0f}s" if short else _plural(int(seconds), "second")


def _short_error(exc: BaseException) -> str:
    """A short, safe failure summary. Never str(exc) of an HTTP error: it can carry the URL."""
    if isinstance(exc, QuotaExhausted):
        return str(exc)  # our own fixed wording
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        if code == 429:
            return "rate limited"
        if code >= 500:
            return f"provider error {code}"
        return f"request rejected, HTTP {code}"
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return "timed out"
    return type(exc).__name__


# Anything in an exception message that could be a URL, a credential or a long opaque token.
_SECRETISH = re.compile(
    r"https?://\S+|(?i:\b(?:api[_-]?key|key|token|secret|password|authorization)\b\s*[=:]\s*\S+)|\b[A-Za-z0-9_\-]{32,}\b"
)


def recommendation_error_summary(exc: BaseException) -> str:
    """Short, safe description of a recommendation-drafting failure for the snapshot record:
    the exception type plus the first line of its message, with URLs, key=value credentials and
    long opaque tokens redacted, capped at 160 characters."""
    lines = str(exc).strip().splitlines()
    first = _SECRETISH.sub("[redacted]", lines[0]) if lines else ""
    first = _truncate(first, 160)
    return f"{type(exc).__name__}: {first}" if first else type(exc).__name__


def _truncate(text: str, limit: int = 60) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _join_names(names: list[str]) -> str:
    if len(names) <= 1:
        return "".join(names)
    return ", ".join(names[:-1]) + " and " + names[-1]


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _times(samples: int) -> str:
    return {1: "once each", 2: "twice each"}.get(samples, f"{samples} times each")


class _ProviderRun:
    """Per-provider bookkeeping: the on_provider payload plus the skip / auto-skip decision."""

    def __init__(self, provider_id: str, label: str, planned: int, progress: _Progress, should_skip: SkipFn | None):
        self.provider_id = provider_id
        self.label = label
        self.planned = planned
        self.progress = progress
        self._should_skip = should_skip
        self.status = {
            "provider_id": provider_id,
            "label": label,
            "done": 0,
            "total": planned,
            "succeeded": 0,
            "failed": 0,
            "state": "queued",
            "note": None,
            "wait_seconds": None,
            "skip_reason": None,
        }
        self.last_answer_at = _now()
        self.last_problem: str | None = None  # latest failure / wait reason, for the auto-skip message

    def report(self, **fields) -> None:
        self.status.update(fields)
        if self.status["state"] != "waiting":
            self.status["wait_seconds"] = None  # only meaningful while waiting on a retry
        self.progress.provider(self.status)

    def skip_requested(self) -> bool:
        return self._should_skip is not None and bool(self._should_skip(self.provider_id))

    def overdue(self) -> bool:
        return _now() - self.last_answer_at >= AUTO_SKIP_AFTER_SECONDS

    def should_stop(self) -> bool:
        return self.skip_requested() or self.overdue()

    def finish_skipped(self, message: str, note: str, reason: str) -> None:
        """Mark every remaining planned call done (so the overall bar keeps moving) and stop.
        `reason` is structured for the UI: "user", "auto", "failures" or "unavailable"."""
        remaining = self.planned - self.status["done"]
        self.report(state="skipped", note=note, done=self.planned, skip_reason=reason)
        self.progress.step(message, n=remaining)

    def stop(self) -> bool:
        """Skip (by request, or automatically). Returns True when it was a user/skip-all request."""
        if self.skip_requested():
            self.finish_skipped(f"{self.label} skipped — continuing with the answers collected so far", "skipped", "user")
            return True
        why = self.last_problem or "no response"
        self.finish_skipped(
            f"{self.label} auto-skipped: no answer for {_duration(AUTO_SKIP_AFTER_SECONDS)} ({why})",
            f"auto-skipped after {_duration(AUTO_SKIP_AFTER_SECONDS, short=True)} without an answer",
            "auto",
        )
        return False


class _TrackedProvider:
    """Wraps a provider so every attempt (including retries) flips its state back to running and
    is written to the request log."""

    def __init__(self, provider, provider_id: str, on_attempt: Callable[[], None]):
        self._provider = provider
        self._provider_id = provider_id
        self._on_attempt = on_attempt
        self._context = CallContext(RUN)
        self._attempt = 0

    def next_question(self, context: CallContext) -> None:
        self._context, self._attempt = context, 0

    def query(self, prompt, params):
        self._on_attempt()
        self._attempt += 1
        return traced_query(
            self._provider, self._provider_id, prompt, params, self._context, attempt=self._attempt
        )

    def __getattr__(self, name):
        return getattr(self._provider, name)


def _observation(raw: dict, mentions: tuple[EntityMention, ...]) -> Observation:
    return Observation(
        observation_id=raw["observation_id"],
        query_id=raw["query_id"],
        provider_id=raw["provider_id"],
        mentions=mentions,
        intent_type=raw["intent_type"],
    )


def _collect_provider(
    provider_id: str,
    *,
    run_id: str,
    brand: BrandConfig,
    queries: list[Query],
    unscored_queries: Sequence[Query] = (),
    samples: int,
    round: int,
    record: bool,
    sampling_params: SamplingParams,
    progress: _Progress,
    should_skip: SkipFn | None = None,
    skipped_on_request: set[str] | None = None,
    status_out: dict[str, dict] | None = None,
) -> list[tuple[dict, Observation]]:
    """All samples for one provider, sequentially (keeps per-provider rate limits sane).
    Scored queries get ids q<i>, unscored (brand-named) ones p<i>.
    Returns (raw-observation dict, Observation) per successful call; failures are skipped (AC-9).
    Stops early — keeping what it has — when should_skip(provider_id) turns True, after
    GIVE_UP_AFTER_CONSECUTIVE_FAILURES failed calls in a row, or after AUTO_SKIP_AFTER_SECONDS
    without a successful answer. Providers skipped on request are added to `skipped_on_request`.
    The provider's final progress status (planned / succeeded / failed / skip reason) is left in
    `status_out[provider_id]`, for the run's usage tally (AC-11)."""
    from app.collection.registry import build_provider
    from app.collection.retry import Skipped, query_with_retry

    label = _label(provider_id)
    record = record and provider_id not in OFFLINE_PROVIDERS
    if record:
        from app.collection.providers.replay import record_response

    planned = (len(queries) + len(unscored_queries)) * samples
    run = _ProviderRun(provider_id, label, planned, progress, should_skip)
    if status_out is not None:
        status_out[provider_id] = run.status  # the same dict, so it ends up holding the final state
    try:
        provider = build_provider(provider_id, brand=brand, round=round)
    except Exception as exc:  # noqa: BLE001 - one unusable provider must not kill the run
        # Registry errors are our own messages (they name the missing setting, never a key).
        reason = _truncate(str(exc), 120) if isinstance(exc, (ValueError, KeyError)) else _short_error(exc)
        run.finish_skipped(f"{label} unavailable, skipped for this run ({reason})", f"unavailable ({reason})", "unavailable")
        return []

    def stop(records: list) -> list:
        if run.stop() and skipped_on_request is not None:
            skipped_on_request.add(provider_id)
        return records

    tracked = _TrackedProvider(provider, provider_id, lambda: run.report(state="running", note=None))
    run.last_answer_at = _now()
    run.report(state="running")

    alias_table = brand.alias_table()
    replay_path = paths.DATA_DIR / "replay" / f"{brand.brand_key}.json"
    records: list[tuple[dict, Observation]] = []
    consecutive_failures = 0
    groups = [("q", "question", queries, True), ("p", "brand-named question", unscored_queries, False)]
    for prefix, noun, group, scored in groups:
        for query_index, query in enumerate(group):
            for sample_index in range(samples):
                query_id = f"{prefix}{query_index}"
                observation_id = f"{provider_id}:{query_id}-s{sample_index}"
                where = f"{noun} {query_index + 1}"
                if run.should_stop():
                    return stop(records)

                position = f"{where} of {len(group)}"

                def on_wait(seconds: float, reason: str, _where: str = position) -> None:
                    run.last_problem = reason
                    run.report(
                        state="waiting", note=f"waiting {seconds:.0f}s — {reason}",
                        wait_seconds=max(0, math.ceil(seconds)),
                    )
                    progress.note(f"{label} {reason} — waiting {seconds:.0f}s before retrying ({_where})")

                tracked.next_question(CallContext(RUN, brand.brand_key, run_id, query_id, sample_index))
                try:
                    result = query_with_retry(
                        tracked, query.text, sampling_params, should_stop=run.should_stop, on_wait=on_wait
                    )
                except Skipped:
                    return stop(records)
                except QuotaExhausted as exc:
                    # Daily quota gone: every further call would be rejected too, so stop now
                    # instead of burning retries and waiting out the auto-skip timer.
                    resets = f", resets in about {_duration(math.ceil(exc.resets_in / 60) * 60)}" if exc.resets_in else ""
                    run.report(failed=run.status["failed"] + 1)
                    run.finish_skipped(
                        f"{label} {exc}{resets} — skipped for the rest of this run",
                        f"{exc}{resets}",
                        "unavailable",
                    )
                    return records
                except Exception as exc:  # noqa: BLE001 - one failed sample must not kill the run
                    consecutive_failures += 1
                    run.last_problem = _short_error(exc)
                    run.report(
                        state="running", note=None,
                        done=run.status["done"] + 1, failed=run.status["failed"] + 1,
                    )
                    progress.step(f"{label} · {where}, answer {sample_index + 1} failed ({run.last_problem})")
                    if consecutive_failures >= GIVE_UP_AFTER_CONSECUTIVE_FAILURES:
                        # Each failure has already used up its retries (minutes, on a rate limit), so a
                        # provider that keeps failing (quota gone) would otherwise stall the whole run.
                        run.finish_skipped(
                            f"{label} skipped for the rest of this run after {consecutive_failures} failures in a row",
                            f"skipped after {consecutive_failures} failures in a row",
                            "failures",
                        )
                        return records
                    continue
                consecutive_failures = 0
                run.last_answer_at = _now()
                run.last_problem = None

                if record:
                    try:
                        record_response(replay_path, query.text, result)
                    except Exception as exc:  # noqa: BLE001 - recording is best-effort
                        progress.note(f"{label} · could not save this answer for replay ({type(exc).__name__})")

                with tracing.span("analysis.mentions", {"provider.id": provider_id}):
                    mentions = detect_mentions(result.payload, alias_table)
                raw = {
                    "observation_id": observation_id,
                    "query_id": query_id,
                    "query_text": query.text,
                    "intent_type": query.intent_type,
                    "provider_id": provider_id,
                    "model_version": result.model_version,
                    "response_text": result.payload,
                    "mentions": [asdict(m) for m in mentions],
                    "scored": scored,
                    "latency_ms": result.latency_ms,
                    "usage": normalize_usage(result.token_usage),
                    "truncated": was_truncated(result.raw_meta),
                }
                journal.write(brand.brand_key, run_id, {"answer": raw})
                records.append((raw, _observation(raw, mentions)))
                self_hit = any(m.entity_id == SELF_ENTITY_ID for m in mentions)
                run.report(
                    state="running", note=None,
                    done=run.status["done"] + 1, succeeded=run.status["succeeded"] + 1,
                )
                progress.step(
                    f"{label} · {where} of {len(group)}, answer {sample_index + 1} of {samples}"
                    f" · “{_truncate(query.text)}”{' · brand mentioned' if self_hit else ''}"
                )
    run.report(state="done", note=None)
    return records


def _traced_collect(provider_id: str, **kwargs) -> list[tuple[dict, Observation]]:
    with tracing.span("collect", {"provider.id": provider_id}) as span:
        records = _collect_provider(provider_id, **kwargs)
        span.set({"count.answers": len(records)})
        return records


def reference_mde(brand: BrandConfig, metrics_v2: dict, run_id: str) -> dict:
    """The smallest VI change a follow-up run can be expected to detect, for this run's
    recommendations: the MDE of the matched comparison with the previous admissible run when
    there is one (it includes real run-to-run drift), else the optimistic within-run value."""
    from app.analysis.matching import match
    from app.tracking.rescore import metrics_for

    for light in reversed(store.load_snapshots(brand.brand_key)):
        if not (light.get("admission") or {}).get("admissible", True):
            continue
        previous = metrics_for(brand.brand_key, light, brand=brand)
        if not previous:
            continue
        comparison = match(
            previous["cells"], metrics_v2["cells"], SELF_ENTITY_ID, seed_basis=f"{light.get('run_id')}|{run_id}"
        )
        if comparison["verdict"] != "insufficient_data" and comparison["mde"] is not None:
            return {"value": comparison["mde"], "method": "previous_run", "run_id": light.get("run_id")}
        break
    return {"value": metrics_v2.get("mde_design"), "method": "design", "run_id": None}


def _auto_round(brand_key: str) -> int:
    """Next synthetic round: each synthetic run simulates a later week of demo data."""
    return sum(1 for r in store.load_snapshots(brand_key) if r.get("data_origin") == "synthetic") + 1


@dataclass(frozen=True)
class _Plan:
    """What a run set out to ask: everything scoring needs besides the answers. Journalled before
    the first call, so the run can still be scored by another process."""

    run_id: str
    providers: list[str]
    query_ids: list[str]
    unscored_count: int  # brand-named questions
    samples: int
    query_set_content_hash: str
    query_set_template_version: str
    sampling_config: dict
    started_at: str
    confirmed_facts: dict | None = None  # what Truth Check compares the answers with


@tracing.traced("run")
def run_pipeline(
    brand_key: str,
    *,
    providers: str = "auto",
    samples: int = 3,
    round: int | None = None,
    record: bool = False,
    on_progress: ProgressFn | None = None,
    should_skip: SkipFn | None = None,
    on_provider: ProviderFn | None = None,
) -> dict:
    """Run one tracking snapshot for `brand_key`, persist it and return the record.

    `round` only affects the offline synthetic provider; None picks the next round
    automatically (existing synthetic snapshots for the brand + 1).

    `should_skip(provider_id)` is polled before every call and during retry waits; when it
    returns True that provider stops and the run continues with what was collected.
    `on_provider(payload)` receives per-provider progress (CONTRACT §7, ProviderProgress).

    Raises KeyError for an unknown brand, ValueError for a bad provider spec/sample count,
    RuntimeError only if not a single scored observation was collected.
    """
    from app.collection.registry import resolve_provider_ids

    if samples < 1:
        raise ValueError("samples must be >= 1")
    brand = get_brand(brand_key)
    provider_ids = resolve_provider_ids(providers)
    if not provider_ids:
        raise ValueError(f"No providers resolved from {providers!r}")
    if round is None:
        round = _auto_round(brand.brand_key)

    # 1-2. Frozen query set (the brand's reviewed questions, or the template defaults).
    # Only questions that don't name the brand are scored (PRD §10.1); brand-named ones are
    # asked too, but kept as evidence only. No phrasing expansion: canonical text keeps the
    # instrument stable and the call volume down.
    query_set, queries, unscored_queries = question_sets.build_query_set(brand)
    if not queries:
        raise ValueError(f"{brand.name} has no enabled questions that can be scored")
    # One short question per kind of confirmed fact. Never scored, and outside the frozen query set,
    # so confirming facts doesn't start a new trend baseline.
    unscored_queries = [*unscored_queries, *facts_store.extra_queries(brand, unscored_queries)]
    query_ids = [f"q{i}" for i in range(len(queries))]
    sampling_params = SamplingParams()

    total = len(provider_ids) * (len(queries) + len(unscored_queries)) * samples
    progress = _Progress(total, on_progress, on_provider)
    per_provider = len(queries) + len(unscored_queries)
    for pid in provider_ids:
        progress.provider({
            "provider_id": pid, "label": _label(pid), "done": 0, "total": per_provider * samples,
            "succeeded": 0, "failed": 0, "state": "queued", "note": None, "wait_seconds": None,
            "skip_reason": None,
        })
    extra = (
        f" + {_plural(len(unscored_queries), 'brand-named question')} (not scored)" if unscored_queries else ""
    )
    progress.note(
        f"Asking {_join_names([_label(p) for p in provider_ids])} {_plural(len(queries), 'question')}{extra}, "
        f"{_times(samples)} ({_plural(total, 'call')})"
    )

    # 3-4. Collect: providers in parallel, each provider's calls sequential.
    plan = _Plan(
        run_id=str(uuid.uuid4()),
        providers=provider_ids,
        query_ids=query_ids,
        unscored_count=len(unscored_queries),
        samples=samples,
        query_set_content_hash=query_set.content_hash,
        query_set_template_version=query_set.template_set_version,
        sampling_config=query_set.sampling_config,
        started_at=datetime.now(UTC).isoformat(),
        confirmed_facts=facts_store.for_check(brand),
    )
    journal.write(brand.brand_key, plan.run_id, {"plan": asdict(plan)})
    skipped_on_request: set[str] = set()
    provider_status: dict[str, dict] = {}
    try:
        with ThreadPoolExecutor(max_workers=len(provider_ids)) as pool:
            futures = [
                pool.submit(
                    tracing.carry(_traced_collect),
                    pid,
                    run_id=plan.run_id,
                    brand=brand,
                    queries=queries,
                    unscored_queries=unscored_queries,
                    samples=samples,
                    round=round,
                    record=record,
                    sampling_params=sampling_params,
                    progress=progress,
                    should_skip=should_skip,
                    skipped_on_request=skipped_on_request,
                    status_out=provider_status,
                )
                for pid in provider_ids
            ]
            per_provider = [f.result() for f in futures]
    except Exception as exc:
        # A cancelled run saves nothing; after any other failure the answers stay in the journal.
        if getattr(exc, "discard_answers", False):
            journal.discard(brand.brand_key, plan.run_id)
        raise
    completed_at = datetime.now(UTC)

    collected = [pair for records in per_provider for pair in records]
    if not any(raw["scored"] for raw, _ in collected):
        journal.discard(brand.brand_key, plan.run_id)
        if skipped_on_request:
            raise RuntimeError("No answers were collected before the run was skipped")
        raise RuntimeError(
            f"No observations collected for {brand_key!r} from {', '.join(provider_ids)} — every scored call failed"
        )
    # Calls, failures and tokens per provider for this run (AC-11).
    usage = {
        pid: tally_answers((raw for raw, _ in records), provider_status.get(pid, {}))
        for pid, records in zip(provider_ids, per_provider, strict=True)
    }
    return _score_and_store(brand, plan, collected, usage=usage, completed_at=completed_at, progress=progress)


@tracing.traced("run.recover")
def finish_interrupted_run(brand_key: str, run_id: str) -> dict | None:
    """Score and store a run whose process died (or whose scoring failed) from its journalled
    answers. Nothing is asked again: what was not collected counts as missing, so the run is
    normally `partial`, and the admission policy decides whether it may be trended. None when
    there is nothing to save. Raises KeyError for an unknown brand."""
    plan_fields, answers, last_answer_at = journal.read(brand_key, run_id)
    already_stored = store.get_snapshot(brand_key, run_id, include_raw=False) is not None
    if already_stored or plan_fields is None or not any(a["scored"] for a in answers):
        journal.discard(brand_key, run_id)
        return None
    plan = _Plan(**plan_fields)
    brand = get_brand(brand_key)
    # The brand may have been edited since: detect again, so the stored mentions always match the
    # alias table stored with the run.
    alias_table = brand.alias_table()
    order = {pid: i for i, pid in enumerate(plan.providers)}
    collected = []
    for raw in sorted(answers, key=lambda a: order.get(a["provider_id"], len(order))):  # stable: as asked
        mentions = detect_mentions(raw["response_text"], alias_table)
        collected.append(({**raw, "mentions": [asdict(m) for m in mentions]}, _observation(raw, mentions)))
    planned = (len(plan.query_ids) + plan.unscored_count) * plan.samples
    usage = {}
    for pid in plan.providers:
        raws = [raw for raw, _ in collected if raw["provider_id"] == pid]
        # How many calls failed died with the process; the request log still has them.
        usage[pid] = tally_answers(raws, {"total": planned, "succeeded": len(raws), "skip_reason": "interrupted"})
    return _score_and_store(
        brand, plan, collected, usage=usage, completed_at=last_answer_at, progress=_Progress(planned, None)
    )


def _score_and_store(
    brand: BrandConfig,
    plan: _Plan,
    collected: list[tuple[dict, Observation]],
    *,
    usage: dict[str, dict],
    completed_at: datetime,
    progress: _Progress,
) -> dict:
    """Everything after collection: scores, gaps, recommendations and the stored snapshot."""
    from app.recommendation.engine import recommend_detailed

    run_id = plan.run_id
    confirmed_facts = plan.confirmed_facts
    scored_pairs = [(raw, obs) for raw, obs in collected if raw["scored"]]
    unscored_raws = [raw for raw, _ in collected if not raw["scored"]]
    raw_observations = [raw for raw, _ in scored_pairs]
    observations = [obs for _, obs in scored_pairs]

    # 5. Pure analysis — scored (unprompted) observations only.
    from app.tracking.rescore import compute_for_answers

    competitor_ids = brand.competitor_ids()
    detection_config = DetectionConfig()
    progress.note("Scoring answers…")
    with tracing.span("analysis.score", {"run.id": run_id, "count.answers": len(observations)}):
        analysis_result = score(
            observations, SELF_ENTITY_ID, competitor_ids,
            n_bootstrap=_BOOTSTRAP_ITERATIONS, rng=random.Random(_BOOTSTRAP_SEED),
        )
        metrics_v2 = compute_for_answers(raw_observations, brand.alias_table(), competitor_ids, run_id=run_id)
    with tracing.span("analysis.gaps", {"run.id": run_id}) as gap_span:
        fact_checks = (
            check_run(unscored_raws, confirmed_facts, brand.alias_table(), confirmed_facts["category"], by_name_only=True)
            if confirmed_facts else []
        )
        gaps = detect_gaps(observations, SELF_ENTITY_ID, competitor_ids, detection_config, fact_checks=fact_checks)
        gap_span.set({"count.gaps": len(gaps)})
    # A drafting failure must not lose a collected run, and must not pass for "nothing to
    # recommend" either: the snapshot records it (recommendation_status / _error).
    recommendation_status, recommendation_error = "ok", None
    from app.tracking import impact_ledger

    mde_reference = reference_mde(brand, metrics_v2, run_id)
    uptake_priors = impact_ledger.current_priors(brand.brand_key)
    try:
        with tracing.span("recommendation", {"run.id": run_id}) as recommendation_span:
            drafted = recommend_detailed(
                gaps, observations, SELF_ENTITY_ID, competitor_ids, entity_names=brand.entity_names(),
                metrics_v2=metrics_v2, mde=mde_reference["value"], detection_config=detection_config,
                priors=uptake_priors,
            )
            recommendation_span.set({"count.recommendations": len(drafted.passed)})
        recommendations, recommendations_total = list(drafted.passed), drafted.total
    except Exception as exc:  # noqa: BLE001 - never throw away a collected run over drafting
        recommendation_status, recommendation_error = "failed", recommendation_error_summary(exc)
        progress.note(f"Recommendations could not be drafted ({type(exc).__name__}); saving the run without them")
        recommendations, recommendations_total = [], 0

    # 6. Snapshot -> store. Admission/completeness is judged on the scored questions only;
    # brand-named answers are appended afterwards so they show up as evidence.
    snapshot = build_snapshot(
        brand_key=brand.brand_key,
        brand_name=brand.name,
        entities=brand.entity_names(),
        providers=plan.providers,
        query_ids=plan.query_ids,
        samples_per_query=plan.samples,
        query_set_content_hash=plan.query_set_content_hash,
        query_set_template_version=plan.query_set_template_version,
        sampling_config=plan.sampling_config,
        raw_observations=raw_observations,
        analysis_result=analysis_result,
        gaps=[asdict(g) for g in gaps],
        recommendations=[asdict(r) for r in recommendations],
        recommendation_status=recommendation_status,
        recommendation_error=recommendation_error,
        recommendations_total=recommendations_total,
        started_at=datetime.fromisoformat(plan.started_at),
        completed_at=completed_at,
        run_id=run_id,
        entity_alias_table=brand.alias_table(),
        metrics_v2=metrics_v2,
        detection_config=asdict(detection_config),
        bootstrap={"seed": _BOOTSTRAP_SEED, "iterations": _BOOTSTRAP_ITERATIONS},
    )
    snapshot["raw_observations"] = [*snapshot["raw_observations"], *unscored_raws]
    snapshot["unscored_observation_count"] = len(unscored_raws)
    snapshot["provider_usage"] = usage
    if confirmed_facts:
        # The facts as they were at this run: the wrong-fact gaps are recomputed from these.
        snapshot["confirmed_facts"] = confirmed_facts
    # Inputs of the recommendation ranking that come from history, kept so the run's
    # recommendations can be recomputed from this record alone (scripts/verify_bundle.py).
    snapshot["mde_reference"] = mde_reference
    snapshot["uptake_priors"] = uptake_priors
    from app.tracking.bundle import code_sha

    snapshot["code_sha"] = code_sha()  # which code produced these numbers (None outside a git checkout)
    # Who the AI named, per tracked entity — scored (unprompted) answers only (PRD §10.1).
    snapshot["mention_summary"] = mention_summary(observations, brand.entity_names())
    with tracing.span("store", {"run.id": run_id}):
        store.append_snapshot(snapshot)
    journal.discard(brand.brand_key, run_id)
    progress.note(f"Saved run {snapshot['run_id']} ({snapshot['status']})")
    try:
        # Completed actions: record what this run says about the change since each was done.
        impact_ledger.record_evaluations(brand.brand_key, snapshot["run_id"])
    except Exception as exc:  # noqa: BLE001 - the audit trail must never lose a collected run
        progress.note(f"Impact checks not updated ({type(exc).__name__})")
    return snapshot
