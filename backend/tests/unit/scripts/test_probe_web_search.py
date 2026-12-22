import importlib.util
from pathlib import Path
from types import SimpleNamespace

import httpx

_PATH = Path(__file__).resolve().parents[3] / "scripts" / "probe_web_search.py"
_spec = importlib.util.spec_from_file_location("probe_web_search", _PATH)
probe = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(probe)

TEXT = "Try Ashok Vada Pav (example.com)."


def _body(end: int = 32) -> dict:
    # The documented Responses API shape, not a recorded live answer.
    return {
        "model": "m-1",
        "output": [
            {"type": "web_search_call", "action": {
                "type": "search", "query": "best vada pav",
                "sources": [{"type": "url", "url": "https://www.example.com/a/"}, {"type": "url", "url": "https://other.in/b"}]}},
            {"type": "web_search_call", "action": {"type": "open_page", "url": "https://other.in/b"}},
            {"type": "message", "content": [{"type": "output_text", "text": TEXT, "annotations": [
                {"type": "url_citation", "url": "https://example.com/a?utm_source=openai", "title": "A",
                 "start_index": 19, "end_index": end}]}]},
        ],
    }


def test_cited_pages_are_kept_apart_from_consulted_ones():
    parsed = probe.parse_response(_body())
    assert parsed["cited_pages"] == ["https://example.com/a"]
    assert parsed["consulted_pages"] == ["https://example.com/a", "https://other.in/b"]
    assert parsed["text"] == TEXT
    assert parsed["offsets_ok"]


def test_only_searches_are_counted_as_billable_calls():
    assert probe.parse_response(_body())["search_calls"] == 1


def test_out_of_range_offsets_are_reported():
    assert not probe.parse_response(_body(end=999))["offsets_ok"]


def test_canonical_url_drops_tracking_but_keeps_page_parameters():
    assert probe.canonical_url("http://WWW.Example.com/x/?id=3&utm_source=openai#top") == "https://example.com/x?id=3"


def test_pick_questions_spreads_over_intents():
    qs = [SimpleNamespace(intent_type=i, text=t) for i, t in [("a", "a1"), ("a", "a2"), ("b", "b1")]]
    assert [q.text for q in probe.pick_questions(qs, 2)] == ["a1", "b1"]


def test_error_summary_never_carries_the_provider_message():
    r = httpx.Response(401, json={"error": {"code": "invalid_api_key", "message": "Incorrect key sk-abc"}})
    assert probe._error(r) == "HTTP 401 (invalid_api_key)"
