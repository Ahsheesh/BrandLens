"""The request log: every request sent is counted once, with its cost, and nothing secret."""

from datetime import UTC, date, datetime

import httpx
import pytest

from app import paths
from app.collection import trace
from app.collection.pricing import cost_usd
from app.collection.types import CollectionResult, SamplingParams
from app.collection.usage import summarize

TODAY = datetime.now(UTC).date()


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    return tmp_path


def _http_error(status):
    request = httpx.Request("POST", "https://api.example/?key=SECRETKEY")
    return httpx.HTTPStatusError("SECRETKEY", request=request, response=httpx.Response(status, request=request))


class _Provider:
    model = "openai/gpt-oss-120b"

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)

    def query(self, prompt, params):
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return CollectionResult("groq", "llm", self.model, "answer text", 1000, outcome, {"finish_reason": "stop"})


USAGE = {"prompt_tokens": 100, "completion_tokens": 1900, "total_tokens": 2000}


def _ask(provider, attempt=1, context=None):
    context = context or trace.CallContext(trace.RUN, "b", "run-1", "q0", 0)
    return trace.traced_query(provider, "groq", "the prompt", SamplingParams(), context, attempt=attempt)


def test_failures_and_retries_are_logged_without_secrets(data_dir):
    provider = _Provider(_http_error(429), USAGE)
    with pytest.raises(httpx.HTTPStatusError):
        _ask(provider)
    _ask(provider, attempt=2)
    first, second = trace.load("run-1")
    assert (first["ok"], first["error"], first["http_status"], first["model"]) == (False, "rate_limited", 429, provider.model)
    assert first["cost_usd"] is None
    assert second["ok"] and second["attempt"] == 2 and second["total_tokens"] == 2000
    assert second["cost_usd"] == pytest.approx((100 * 0.33 + 1900 * 0.71) / 1e6)
    text = "".join(p.read_text() for p in (data_dir / "calls").iterdir())
    assert not any(secret in text for secret in ("SECRETKEY", "the prompt", "answer text", "https:"))
    [row] = trace.summarize_run([first, second])
    assert (row["requests"], row["answered"], row["retries"], row["errors"]) == (2, 1, 1, {"rate_limited": 1})
    assert row["median_latency_ms"] == row["max_latency_ms"] == 1000 and row["unpriced"] == 0


@pytest.mark.parametrize("exc,code", [(httpx.ReadTimeout("x"), "timeout"), (httpx.ConnectError("x"), "network"),
                                      (KeyError("candidates"), "bad_response"), (_http_error(503), "server_error"),
                                      (_http_error(401), "rejected")])
def test_error_codes(exc, code):
    assert trace.error_code(exc)[0] == code


def test_offline_providers_are_not_logged_and_a_full_disk_is_not_fatal(monkeypatch):
    trace.record(trace.CallContext(trace.RUN), "synthetic", model="m", latency_ms=0)
    assert trace.load() == []
    monkeypatch.setattr(trace, "_append", lambda _c: (_ for _ in ()).throw(OSError("disk full")))
    trace.record(trace.CallContext(trace.RUN), "groq", model="m", latency_ms=0)


def test_image_requests_are_logged_apart_and_only_when_sent():
    class NotSet(Exception):
        pass

    def refused():
        raise NotSet

    def failed():
        try:
            raise _http_error(500)
        except httpx.HTTPStatusError:
            raise RuntimeError("wrapped") from None

    context = trace.CallContext(trace.CAMPAIGN_IMAGE)
    with pytest.raises(NotSet):
        trace.traced_image(refused, "gemini", "img", context, NotSet)
    with pytest.raises(RuntimeError):
        trace.traced_image(failed, "gemini", "img", context, NotSet)
    assert trace.traced_image(lambda: b"png", "gemini", "img", context, NotSet) == b"png"
    assert [c["http_status"] for c in trace.load()] == [500, None]
    usage = summarize([], today=TODAY, calls=trace.load())["gemini"]
    assert usage["image_calls"] == 2 and usage["calls"] == usage["calls_today"] == 0


def test_usage_counts_each_run_from_the_log_or_its_tally_never_both():
    provider = _Provider(_http_error(429), USAGE, USAGE, USAGE)
    with pytest.raises(httpx.HTTPStatusError):
        _ask(provider)
    _ask(provider, attempt=2)
    _ask(provider, context=trace.CallContext(trace.RUN, "b", "cancelled-run", "q0", 0))
    _ask(provider, context=trace.CallContext(trace.CAMPAIGN_COPY))
    now = datetime.now(UTC).isoformat()
    tally = {"succeeded": 1, "failed": 0, "total_tokens": 2000, "prompt_tokens": 100, "completion_tokens": 1900, "latency_ms": 1000}
    snaps = [
        {"run_id": "run-1", "collection_completed_at": now, "provider_usage": {"groq": tally}},
        {"run_id": "older", "collection_completed_at": "2026-10-01T00:00:00+00:00",
         "provider_usage": {"groq": {**tally, "succeeded": 4, "failed": 1, "latency_ms": 12000}}},
    ]
    u = summarize(snaps, today=TODAY, calls=trace.load())["groq"]
    assert u["runs"] == 2 and u["calls"] == 4 + 5 and u["failed"] == 1 + 1 and u["calls_today"] == 4
    assert u["total_tokens"] == 3 * 2000 + 2000 and u["tokens_today"] == 6000 and u["priced_answers"] == 3
    assert u["avg_latency_ms"] == round((3 * 1000 + 12000) / 7)
    assert u["cost_usd"] == pytest.approx(3 * (100 * 0.33 + 1900 * 0.71) / 1e6)


def test_forgetting_a_brand_keeps_the_counts():
    _ask(_Provider(USAGE))
    trace.forget_brand("b")
    [call] = trace.load()
    assert call["brand_key"] is None and call["total_tokens"] == 2000


def test_list_prices():
    usage = {"prompt": 1_000_000, "completion": 1_000_000, "total": 2_000_000}
    on = date(2026, 12, 22)
    assert cost_usd("gemini", "gemini-3.1-flash-lite", usage, on) == pytest.approx(1.75)
    assert cost_usd("gemini", "models/gemini-3.6-flash", usage, on) == pytest.approx(4.50)
    assert cost_usd("gemini", "gemini-3.6-flash", usage, date(2027, 1, 1)) == pytest.approx(9.00)
    assert cost_usd("openai", "gpt-4o-mini-2024-07-18", usage, on) == pytest.approx(0.75)
    assert cost_usd("anthropic", "claude-haiku-4-5-20251001", usage, on) == pytest.approx(6.0)
    assert cost_usd("ollama", "llama3.2", None, on) == 0.0
    assert cost_usd("gemini", "gemini-3.1-flash-lite-preview", usage, on) is None  # unknown is not free
    assert cost_usd("custom", "gpt-4o-mini", usage, on) is None
    assert cost_usd("openai", "gpt-4o-mini", None, on) is None
