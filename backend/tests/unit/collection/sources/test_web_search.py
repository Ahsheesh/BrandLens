"""The bodies below follow the providers' published formats. They are not recorded live answers."""

import json
from types import SimpleNamespace

import httpx
import pytest

from app import paths
from app.collection import trace
from app.collection.sources import web_search as ws
from app.config.settings import Settings

CONTEXT = trace.CallContext(trace.SOURCE_CHECK, "b", run_id="src-1")


def _openai(end=32, text="Try Ashok Vada Pav (example.com)."):
    note = {"type": "url_citation", "url": "https://example.com/a", "title": "A", "start_index": 19, "end_index": end}
    return {"model": "m-1", "status": "completed", "output": [
        {"type": "web_search_call", "action": {"type": "search", "sources": [{"url": "https://other.in/b"}]}},
        {"type": "web_search_call", "action": {"type": "open_page", "url": "https://other.in/b"}},
        {"type": "message", "content": [{"type": "output_text", "text": "Hi."},
                                        {"type": "output_text", "text": text, "annotations": [note]}]}]}


def test_openai_spans_are_offsets_into_the_whole_answer():
    a = ws.parse_openai(_openai())
    (c,) = a.citations
    assert a.text[c.start:c.end] == "(example.com)"
    assert (a.searches, a.consulted) == (1, ("https://other.in/b",))


def test_a_span_outside_the_text_is_dropped_but_the_page_is_kept():
    (c,) = ws.parse_openai(_openai(end=999)).citations
    assert (c.url, c.start, c.end) == ("https://example.com/a", None, None)


def test_claude():
    a = ws.parse_anthropic({
        "model": "claude-x", "stop_reason": "end_turn", "usage": {"server_tool_use": {"web_search_requests": 1}},
        "content": [
            {"type": "web_search_tool_result", "content": [{"type": "web_search_result", "url": "https://other.in/b"}]},
            {"type": "web_search_tool_result", "content": {"type": "web_search_tool_result_error", "error_code": "max_uses_exceeded"}},
            {"type": "text", "text": "Try "},
            {"type": "text", "text": "Ashok Vada Pav", "citations": [{"url": "https://example.com/a", "title": "A"}]}]})
    (c,) = a.citations
    assert a.text[c.start:c.end] == "Ashok Vada Pav"
    assert (a.searches, a.search_errors, a.consulted) == (1, ("max_uses_exceeded",), ("https://other.in/b",))


def test_groq_markers_without_a_page_are_counted_not_cited():
    a = ws.parse_groq({"choices": [{"message": {"content": "Ashok 【2†L6-L10】 is popular"}}]})
    assert (a.unmapped_markers, a.citations) == (1, ())


def test_tavily_markers_map_to_numbered_results():
    a = ws.parse_tavily({"results": [{"url": "https://example.com/a", "title": "A"}, {"url": "https://other.in/b"}]},
                        {"choices": [{"message": {"content": "Ashok [2] and Aaram [7]"}}]})
    (c,) = a.citations
    assert (c.url, a.text[c.start:c.end], a.unmapped_markers) == ("https://other.in/b", "[2]", 1)


@pytest.mark.parametrize("url", ["javascript:alert(1)", "ftp://x.example/a", "https://x.example:port/", None])
def test_only_web_addresses_count_as_pages(url):
    a = ws.parse_anthropic({"content": [{"type": "text", "text": "x", "citations": [{"url": url}]}]})
    assert a.citations == ()


@pytest.mark.parametrize("parse", [ws.parse_openai, ws.parse_anthropic, ws.parse_groq])
def test_an_empty_body_is_an_empty_answer(parse):
    a = parse({})
    assert (a.text, a.citations, a.searches) == ("", (), 0)


def test_one_address_per_page():
    assert ws.canonical_url("http://WWW.Example.com/x/?id=3&utm_source=openai#top") == "https://example.com/x?id=3"
    assert ws.page_id("https://example.com/x") != ws.page_id("https://example.com/x?id=3")


@pytest.fixture
def sent(monkeypatch, tmp_path):
    """Records requests instead of sending them; `replies` holds the answers to give."""
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    requests, replies = [], []

    def post(url, *, headers, json, timeout):
        requests.append((url, headers, json))
        status, body = replies.pop(0) if replies else (200, {})
        return httpx.Response(status, json=body, request=httpx.Request("POST", url))

    monkeypatch.setattr(ws.httpx, "post", post)
    return SimpleNamespace(requests=requests, replies=replies)


KEYS = {"groq_api_key": "k-groq", "tavily_api_key": "k-tavily", "anthropic_api_key": "k-claude", "openai_api_key": "k-openai"}


@pytest.mark.parametrize("service", [s for s in ws.SERVICES if s.adapter], ids=lambda s: s.provider_id)
def test_keys_go_in_headers_only_and_requests_are_logged_without_them(service, sent, tmp_path):
    service.adapter(Settings(**KEYS), model="m", city="Mumbai").ask("best vada pav?", CONTEXT)
    used = [KEYS[k] for k in service.keys]
    assert all(any(key in "".join(h.values()) for _, h, _ in sent.requests) for key in used)
    log = "".join(p.read_text() for p in tmp_path.rglob("*.jsonl"))
    for key in KEYS.values():
        assert key not in json.dumps([(url, body) for url, _, body in sent.requests]) + log
    calls = trace.load("src-1")
    assert calls[-1]["provider_id"] == service.account and all(c["cost_usd"] is None for c in calls)


def test_a_refused_request_is_logged_and_raised(sent):
    sent.replies.append((429, {}))
    with pytest.raises(httpx.HTTPStatusError):
        ws.GroqSearch(Settings(**KEYS), model="m").ask("q", CONTEXT)
    assert trace.load()[0]["error"] == "rate_limited"


def test_groq_questions_are_a_minute_apart(sent):
    now = [100.0]
    provider = ws.GroqSearch(Settings(**KEYS), model="m", clock=lambda: now[0])
    assert provider.pace_seconds() == 0
    provider.ask("q", CONTEXT)
    now[0] += 45
    assert provider.pace_seconds() == 15


def test_build_names_the_missing_key(monkeypatch):
    monkeypatch.setattr(ws, "Settings", lambda: Settings(_env_file=None, groq_api_key="k", tavily_api_key=None))
    with pytest.raises(ValueError, match="TAVILY_API_KEY") as err:
        ws.build("tavily-groq")
    assert "GROQ" not in str(err.value)
    with pytest.raises(ValueError):
        ws.build("demo")
