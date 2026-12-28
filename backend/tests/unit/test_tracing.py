"""Tracing: off unless an address is set, and no span ever holds a question, an answer, a key, a web
address or an error's text."""

import re
import sys
from pathlib import Path

import httpx
import pytest
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app import paths, tracing
from app.brands.registry import get_brand
from app.collection import trace
from app.pipeline import runner
from app.querysets import custom

BRAND = "gajanan_vada_pav"
KEY = "AIzaSECRETKEY0123456789abcdefghij"
ANSWER = "Try Ashok Vada Pav first, then Gajanan Vada Pav. MARKERANSWER"
ERROR_TEXT = f"MARKERERROR https://api.example/v1?key={KEY}"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    yield tmp_path
    tracing.disable()


@pytest.fixture
def spans():
    exporter = InMemorySpanExporter()
    tracing.use_exporter(exporter)
    return exporter


def _gemini(monkeypatch, *, fail_every=0):
    """The real Gemini adapter with the network replaced: every `fail_every`-th request is refused."""
    monkeypatch.setenv("GEMINI_API_KEY", KEY)
    sent = []

    def post(url, **kwargs):
        sent.append(url)
        request = httpx.Request("POST", ERROR_TEXT.split()[1])
        if fail_every and len(sent) % fail_every == 0:
            return httpx.Response(400, request=request, text=ERROR_TEXT)
        return httpx.Response(200, request=request, json={
            "candidates": [{"content": {"parts": [{"text": ANSWER}]}}],
            "modelVersion": "gemini-3.1-flash-lite",
            "usageMetadata": {"promptTokenCount": 11, "candidatesTokenCount": 22, "totalTokenCount": 33},
        })

    monkeypatch.setattr(httpx, "post", post)


def _everything(finished) -> str:
    """Every piece of text a span carries."""
    out = []
    for span in finished:
        out += [span.name, span.status.description or ""]
        out += [f"{k}={v}" for k, v in span.attributes.items()]
        out += [f"{k}={v}" for k, v in span.resource.attributes.items()]
        assert not span.events and not span.links
    return "\n".join(out)


def _assert_nothing_forbidden(finished):
    text = _everything(finished)
    brand = get_brand(BRAND)
    _, scored, unscored = custom.build_query_set(brand)
    forbidden = [KEY, "MARKERANSWER", "MARKERERROR", "://", "Traceback", brand.name, BRAND, ANSWER[:20]]
    forbidden += [q.text for q in [*scored, *unscored]]
    forbidden += list(brand.entity_names().values())
    for value in forbidden:
        assert value not in text, value
    assert not re.search(r"(?i)api[_.]example|[?&]key=", text)


def test_nothing_is_sent_without_an_address(monkeypatch):
    monkeypatch.setattr(tracing, "Settings", lambda: type("S", (), {"tracing_endpoint": None})())
    built = []
    monkeypatch.setattr(tracing, "_build", lambda processor: built.append(processor))
    tracing.reset()
    with tracing.span("run", {"run.id": "r1"}) as span:
        span.set({"count.answers": 1})
    tracing.request_span({"provider_id": "gemini", "latency_ms": 5})
    assert not built and tracing._tracer is tracing._OFF


@pytest.mark.parametrize("address,url", [
    ("http://localhost:6006", "http://localhost:6006/v1/traces"),
    ("http://phoenix:6006/v1/traces", "http://phoenix:6006/v1/traces"),
    ("localhost:6006", None),
    ("http://user:password@localhost:6006", None),
    ("file:///tmp/x", None),
])
def test_the_address(address, url):
    assert tracing._traces_url(address) == url


def test_attributes_outside_the_list_and_free_text_are_dropped():
    kept = tracing._safe({
        "run.id": "3f2a-11", "llm.model_name": "openai/gpt-oss-120b", "provider.id": "a question with spaces",
        "error.code": "https://api.example/x", "input.value": "best vada pav", "count.answers": 3, "purpose": None,
        "check.id": ["a"],
    })
    assert kept == {"run.id": "3f2a-11", "llm.model_name": "openai/gpt-oss-120b", "count.answers": 3}


def test_a_run_with_refused_requests_leaks_nothing(monkeypatch, spans):
    _gemini(monkeypatch, fail_every=4)
    snapshot = runner.run_pipeline(BRAND, providers="gemini", samples=1)
    finished = spans.get_finished_spans()
    _assert_nothing_forbidden(finished)

    by_name = {}
    for span in finished:
        by_name.setdefault(span.name, []).append(span)
    assert {"run", "collect", "ai.request", "analysis.mentions", "analysis.score", "analysis.gaps",
            "recommendation", "store"} <= set(by_name)
    [root] = by_name["run"]
    [collect] = by_name["collect"]
    assert root.parent is None and collect.parent.span_id == root.context.span_id  # across the thread
    requests = by_name["ai.request"]
    assert all(r.parent.span_id == collect.context.span_id for r in requests)
    assert len(requests) == len(trace.load(snapshot["run_id"]))  # one span per logged request
    failed = [r for r in requests if r.attributes.get("error.code")]
    assert failed and {r.attributes["error.code"] for r in failed} == {"rejected"}
    assert failed[0].attributes["http.status_code"] == 400
    ok = next(r for r in requests if not r.attributes.get("error.code"))
    assert ok.attributes["llm.token_count.total"] == 33 and ok.attributes["run.id"] == snapshot["run_id"]


def test_an_exception_becomes_a_code_without_its_text(monkeypatch, spans):
    _gemini(monkeypatch)

    def broken(*args, **kwargs):
        raise ValueError(ERROR_TEXT)

    monkeypatch.setattr(runner, "score", broken)
    with pytest.raises(ValueError):
        runner.run_pipeline(BRAND, providers="gemini", samples=1)
    finished = spans.get_finished_spans()
    _assert_nothing_forbidden(finished)
    failed = {s.name: s.attributes["error.code"] for s in finished if "error.code" in s.attributes}
    assert failed == {"analysis.score": "failed", "run": "failed"}


@pytest.mark.parametrize("check", ["source", "language", "website"])
def test_checks_on_practice_data_leak_nothing(spans, check):
    from app.pipeline import language_check, source_check, website_check

    run = {"source": source_check.run_source_check, "language": language_check.run_language_check,
           "website": website_check.run_website_check}[check]
    run(BRAND)
    finished = spans.get_finished_spans()
    assert f"check.{check}" in {s.name for s in finished}
    _assert_nothing_forbidden(finished)


def test_a_tracing_failure_never_fails_a_request(monkeypatch, spans):
    class Broken:
        def start_span(self, *args, **kwargs):
            raise RuntimeError("boom")

    monkeypatch.setattr(tracing, "_tracer", Broken())
    tracing.request_span({"provider_id": "gemini"})


def test_no_web_request_instrumentation_is_installed():
    """Automatic instrumentation records full addresses, so it is never a dependency."""
    lock = (Path(__file__).resolve().parents[2] / "uv.lock").read_text()
    assert "opentelemetry-instrumentation" not in lock


def test_an_address_without_the_packages_leaves_tracing_off(monkeypatch):
    monkeypatch.setattr(tracing, "Settings", lambda: type("S", (), {"tracing_endpoint": "http://localhost:6006"})())
    monkeypatch.setitem(sys.modules, "opentelemetry.exporter.otlp.proto.http.trace_exporter", None)
    tracing.reset()
    with tracing.span("run"):
        pass
    assert tracing._tracer is tracing._OFF
