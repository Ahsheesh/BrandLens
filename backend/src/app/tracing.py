"""OpenTelemetry spans for a local Phoenix. Off unless TRACING_ENDPOINT is set.

What may leave the process is decided here and nowhere else: only the attributes in `_ALLOWED`, and a
text value only when it looks like a short identifier. A span never carries a question, an answer, a
key, a web address, a brand name or an error's text or traceback: a failure is one short code. Nothing
traces web requests automatically, because that would record full addresses.

Spans go around `app.analysis`, never inside it. The request log (app.collection.trace) is separate and
unchanged: daily limits are counted from it, not from spans.

Needs the optional packages (`uv sync --extra tracing`). Without them, or without an address, every
function here does nothing.
"""

from __future__ import annotations

import contextvars
import functools
import logging
import re
import threading
import time
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.collection.types import QuotaExhausted
from app.config.settings import Settings

log = logging.getLogger(__name__)

_ALLOWED = frozenset({
    "openinference.span.kind", "llm.model_name", "llm.provider", "llm.token_count.prompt",
    "llm.token_count.completion", "llm.token_count.total", "provider.id", "run.id", "check.id", "purpose",
    "attempt", "samples", "truncated", "http.status_code", "error.code",
    "count.providers", "count.answers", "count.gaps", "count.recommendations",
})
# Identifiers only: provider ids, model names, uuids, our own codes. No spaces, so no sentence fits.
_IDENTIFIER = re.compile(r"[A-Za-z0-9@][A-Za-z0-9_.:@/\-]{0,79}")

_OFF = object()
_lock = threading.Lock()
_tracer: Any = None  # None: not decided yet
_provider: Any = None


def _safe(attributes: Mapping[str, Any]) -> dict[str, Any]:
    out = {}
    for key, value in attributes.items():
        if key not in _ALLOWED or value is None:
            continue
        if isinstance(value, str):
            if not _IDENTIFIER.fullmatch(value) or "://" in value or value.startswith("www."):
                continue
        elif not isinstance(value, (bool, int, float)):
            continue
        out[key] = value
    return out


def error_code(exc: BaseException) -> str:
    """A short fixed code for a failure; nothing from the exception's own text."""
    if getattr(exc, "discard_answers", False):
        return "cancelled"
    if isinstance(exc, QuotaExhausted):
        return "quota"
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        return "rate_limited" if status == 429 else "server_error" if status >= 500 else "rejected"
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return "timeout"
    if isinstance(exc, httpx.TransportError):
        return "network"
    return "failed"


def _traces_url(address: str) -> str | None:
    """The OTLP/HTTP traces address, or None when the value can't be one. A password in it is refused."""
    try:
        parts = urlsplit(address.strip())
        usable = parts.scheme in ("http", "https") and parts.hostname and not parts.username and not parts.password
    except ValueError:
        return None
    if not usable:
        return None
    path = parts.path.rstrip("/") or "/v1/traces"
    return f"{parts.scheme}://{parts.netloc}{path}"


def _build(processor: Any) -> Any:
    global _provider
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider

    # Not Resource.create() (it adds whatever the environment says) and not made the global provider
    # (no other library's spans may go out through it).
    _provider = TracerProvider(resource=Resource({"service.name": "brandlens"}))
    _provider.add_span_processor(processor)
    return _provider.get_tracer("brandlens")


def _from_settings() -> Any:
    address = Settings().tracing_endpoint
    if not address:
        return _OFF
    url = _traces_url(address)
    if url is None:
        log.warning("TRACING_ENDPOINT is not an http(s) address without a password; tracing is off")
        return _OFF
    try:
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        return _build(BatchSpanProcessor(OTLPSpanExporter(endpoint=url, timeout=5)))
    except ImportError:
        log.warning("TRACING_ENDPOINT is set but the tracing packages are not installed (uv sync --extra tracing)")
        return _OFF


def _get() -> Any:
    global _tracer
    if _tracer is None:
        with _lock:
            if _tracer is None:
                try:
                    _tracer = _from_settings()
                except Exception as exc:  # noqa: BLE001 - tracing must never stop a run
                    log.warning("Tracing could not be started (%s)", type(exc).__name__)
                    _tracer = _OFF
    return _tracer


def disable() -> None:
    """Off until `reset`, whatever the settings say (tests)."""
    global _tracer
    reset()
    _tracer = _OFF


def reset() -> None:
    """Send what is waiting and forget the setup, so the next span reads the settings again."""
    global _tracer, _provider
    with _lock:
        if _provider is not None:
            _provider.shutdown()
        _provider = _tracer = None


def use_exporter(exporter: Any) -> None:
    """Send spans to `exporter` as each one ends (tests)."""
    global _tracer
    from opentelemetry.sdk.trace.export import SimpleSpanProcessor

    reset()
    _tracer = _build(SimpleSpanProcessor(exporter))


class _Span:
    def __init__(self, span: Any = None):
        self._span = span

    def set(self, attributes: Mapping[str, Any]) -> None:
        if self._span is not None:
            self._span.set_attributes(_safe(attributes))


def _fail(span: Any, code: str) -> None:
    from opentelemetry.trace import Status, StatusCode

    span.set_attribute("error.code", code)
    span.set_status(Status(StatusCode.ERROR, code))


@contextmanager
def span(name: str, attributes: Mapping[str, Any] | None = None) -> Iterator[_Span]:
    """A span around a block. `name` must be a fixed string of ours."""
    tracer = _get()
    if tracer is _OFF:
        yield _Span()
        return
    # record_exception off: it would copy the message and traceback, which can hold an address.
    with tracer.start_as_current_span(
        name, attributes=_safe(attributes or {}), record_exception=False, set_status_on_exception=False
    ) as current:
        try:
            yield _Span(current)
        except BaseException as exc:
            _fail(current, error_code(exc))
            raise


def traced(name: str) -> Callable:
    """`span(name)` around a whole function."""

    def wrap(fn: Callable) -> Callable:
        @functools.wraps(fn)
        def inner(*args: Any, **kwargs: Any) -> Any:
            with span(name):
                return fn(*args, **kwargs)

        return inner

    return wrap


def carry(fn: Callable) -> Callable:
    """`fn` for another thread, keeping the current span as its parent. Call once per submit."""
    context = contextvars.copy_context()
    return lambda *args, **kwargs: context.run(fn, *args, **kwargs)


def request_span(call: Mapping[str, Any]) -> None:
    """One finished AI or search request, from its request-log record. The span is dated back by the
    request's latency, under whatever span is current."""
    tracer = _get()
    if tracer is _OFF:
        return
    try:
        end = time.time_ns()
        current = tracer.start_span(
            "ai.request",
            start_time=end - int(call.get("latency_ms") or 0) * 1_000_000,
            attributes=_safe({
                "openinference.span.kind": "LLM",
                "llm.provider": call.get("provider_id"),
                "llm.model_name": call.get("model"),
                "llm.token_count.prompt": call.get("prompt_tokens"),
                "llm.token_count.completion": call.get("completion_tokens"),
                "llm.token_count.total": call.get("total_tokens"),
                "purpose": call.get("purpose"),
                "run.id": call.get("run_id"),
                "attempt": call.get("attempt"),
                "truncated": call.get("truncated"),
                "http.status_code": call.get("http_status"),
            }),
        )
        if call.get("error"):
            _fail(current, call["error"])
        current.end(end_time=end)
    except Exception as exc:  # noqa: BLE001 - tracing must never fail a request
        log.warning("Could not trace an AI request (%s)", type(exc).__name__)
