"""The AI request log: one record per HTTP request sent to a hosted model.

It is written as each request ends, whatever becomes of the run, so it includes what the per-run
tallies cannot see: automatic retries, cancelled or crashed runs, and campaign drafting. It holds
provider, model version, latency, tokens, list-price cost and a short error code. It never holds
a prompt, an answer, a URL, a key or a provider's error text.

Offline providers (synthetic, replay) send nothing, so they are not logged.

Stored in the `llm_calls` table with DATABASE_URL set, else one line per request in
`DATA_DIR/calls/<YYYY-MM>.jsonl`.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx
from sqlalchemy.exc import SQLAlchemyError

from app import db, paths, tracing
from app.collection.pricing import cost_usd
from app.collection.types import CollectionResult, LLMProvider, SamplingParams
from app.collection.usage import normalize_usage, was_truncated
from app.db import tables

log = logging.getLogger(__name__)

RUN, CAMPAIGN_COPY, CAMPAIGN_IMAGE, SOURCE_CHECK = "run", "campaign_copy", "campaign_image", "source_check"
LANGUAGE_CHECK, TRANSLATION = "language_check", "translation"
SETUP_CHECK = "setup_check"  # scripts/check_setup.py --live
LIMIT_CHECK = "limit_check"  # scripts/live_limits.py
# Images are priced per image and web searches per search, not per token: no cost is better than a wrong one.
UNPRICED = frozenset({CAMPAIGN_IMAGE, SOURCE_CHECK})
OFFLINE = frozenset({"synthetic", "replay", "template"})
_LOCK = threading.RLock()


@dataclass(frozen=True)
class CallContext:
    purpose: str
    brand_key: str | None = None
    run_id: str | None = None
    query_id: str | None = None
    sample: int | None = None


def error_code(exc: BaseException) -> tuple[str, int | None]:
    """(short code, HTTP status) for a failed request; nothing from the exception's own text."""
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        return ("rate_limited" if status == 429 else "server_error" if status >= 500 else "rejected"), status
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return "timeout", None
    if isinstance(exc, httpx.TransportError):
        return "network", None
    return "bad_response", None  # answered, but not in a shape the adapter could read


def record(
    context: CallContext,
    provider_id: str,
    *,
    model: str | None,
    latency_ms: int,
    attempt: int = 1,
    error: BaseException | None = None,
    usage: dict | None = None,
    truncated: bool = False,
) -> None:
    """Log one request. Best effort: a full disk or a lost database must not fail the run."""
    if provider_id in OFFLINE:
        return
    now = datetime.now(UTC)
    code, status = error_code(error) if error is not None else (None, None)
    usage = usage or {}
    call = {
        "at": now.isoformat(),
        "purpose": context.purpose,
        "brand_key": context.brand_key,
        "run_id": context.run_id,
        "query_id": context.query_id,
        "sample": context.sample,
        "attempt": attempt,
        "provider_id": provider_id,
        "model": model,
        "ok": error is None,
        "error": code,
        "http_status": status,
        "latency_ms": latency_ms,
        "prompt_tokens": usage.get("prompt"),
        "completion_tokens": usage.get("completion"),
        "total_tokens": usage.get("total"),
        "truncated": truncated,
        "cost_usd": cost_usd(provider_id, model, usage, now.date())
        if error is None and context.purpose not in UNPRICED else None,
    }
    tracing.request_span(call)
    try:
        _append(call)
    except (OSError, SQLAlchemyError) as exc:
        log.warning("Could not log an AI request (%s)", type(exc).__name__)


def traced_query(
    provider: LLMProvider, provider_id: str, prompt: str, params: SamplingParams, context: CallContext, *, attempt: int = 1
) -> CollectionResult:
    """`provider.query(...)`, logged whether it answers or raises."""
    start = time.monotonic()
    try:
        result = provider.query(prompt, params)
    except Exception as exc:
        elapsed = int((time.monotonic() - start) * 1000)
        record(context, provider_id, model=getattr(provider, "model", None), latency_ms=elapsed, attempt=attempt, error=exc)
        raise
    record(
        context, provider_id, model=result.model_version, latency_ms=result.latency_ms, attempt=attempt,
        usage=normalize_usage(result.token_usage), truncated=was_truncated(result.raw_meta),
    )
    return result


def traced_image(
    generate: Callable[[], bytes], provider_id: str, model: str | None, context: CallContext, not_sent: type[Exception]
) -> bytes:
    """An image request, logged. `not_sent` is raised by a provider that made no request."""
    start = time.monotonic()
    try:
        data = generate()
    except not_sent:
        raise
    except Exception as exc:
        # Image adapters wrap HTTP errors in their own type; the original is the context.
        error = exc.__context__ if isinstance(exc.__context__, httpx.HTTPError) else exc
        record(context, provider_id, model=model, latency_ms=int((time.monotonic() - start) * 1000), error=error)
        raise
    record(context, provider_id, model=model, latency_ms=int((time.monotonic() - start) * 1000))
    return data


# --- storage


def _dir() -> Path:
    return paths.DATA_DIR / "calls"


def _append(call: dict) -> None:
    if db.enabled():
        tables.insert_calls([call])
        return
    path = _dir() / f"{call['at'][:7]}.jsonl"
    with _LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(call, ensure_ascii=False) + "\n")


def read_file(path: Path) -> list[dict]:
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            call = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(call, dict) and call.get("provider_id"):
            out.append(call)
    return out


def load(run_id: str | None = None) -> list[dict]:
    """Logged requests, oldest first: one run's, or all of them."""
    if db.enabled():
        return tables.calls(run_id)
    if not _dir().is_dir():
        return []
    found = [call for path in sorted(_dir().glob("*.jsonl")) for call in read_file(path)]
    return [c for c in found if run_id is None or c.get("run_id") == run_id]


def forget_brand(brand_key: str) -> None:
    """Called when a brand is deleted: the counts stay (they are this server's quota use), the
    brand's name goes. With PostgreSQL `tables.delete_brand_rows` already did the table."""
    if not _dir().is_dir():
        return
    from app.tracking.store import write_atomic

    with _LOCK:
        for path in _dir().glob("*.jsonl"):
            calls = read_file(path)
            if any(c.get("brand_key") == brand_key for c in calls):
                lines = [{**c, "brand_key": None} if c.get("brand_key") == brand_key else c for c in calls]
                write_atomic(path, "".join(json.dumps(c, ensure_ascii=False) + "\n" for c in lines))


def summarize_run(calls: Iterable[dict]) -> list[dict]:
    """Per provider: requests, failures by code, tokens, list-price cost, typical and slowest latency."""
    by_provider: dict[str, list[dict]] = {}
    for call in calls:
        by_provider.setdefault(call["provider_id"], []).append(call)
    out = []
    for provider_id, rows in sorted(by_provider.items()):
        answered = [r for r in rows if r["ok"]]
        latencies = sorted(r["latency_ms"] for r in answered)
        errors: dict[str, int] = {}
        for r in rows:
            if not r["ok"]:
                errors[r["error"]] = errors.get(r["error"], 0) + 1
        priced = [r["cost_usd"] for r in answered if r["cost_usd"] is not None]
        n = len(latencies)
        out.append({
            "provider_id": provider_id,
            "models": sorted({r["model"] for r in answered if r["model"]}),
            "requests": len(rows),
            "answered": len(answered),
            "retries": sum(1 for r in rows if r["attempt"] > 1),
            "errors": errors,
            "total_tokens": sum(r["total_tokens"] or 0 for r in answered),
            "cost_usd": sum(priced) if priced else None,
            "unpriced": len(answered) - len(priced),
            "median_latency_ms": None if not n else round((latencies[(n - 1) // 2] + latencies[n // 2]) / 2),
            "max_latency_ms": latencies[-1] if n else None,
        })
    return out
