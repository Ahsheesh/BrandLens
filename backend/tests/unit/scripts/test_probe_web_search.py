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
    parsed = probe.parse_openai(_body())
    assert parsed["cited_pages"] == ["https://example.com/a"]
    assert parsed["consulted_pages"] == ["https://example.com/a", "https://other.in/b"]
    assert parsed["text"] == TEXT
    assert parsed["offsets_ok"]


def test_only_searches_are_counted_as_billable_calls():
    assert probe.parse_openai(_body())["search_calls"] == 1


def test_out_of_range_offsets_are_reported():
    assert not probe.parse_openai(_body(end=999))["offsets_ok"]


def test_canonical_url_drops_tracking_but_keeps_page_parameters():
    assert probe.canonical_url("http://WWW.Example.com/x/?id=3&utm_source=openai#top") == "https://example.com/x?id=3"


def test_pick_questions_spreads_over_intents():
    qs = [SimpleNamespace(intent_type=i, text=t) for i, t in [("a", "a1"), ("a", "a2"), ("b", "b1")]]
    assert [q.text for q in probe.pick_questions(qs, 2)] == ["a1", "b1"]


def test_error_summary_never_carries_the_provider_message():
    r = httpx.Response(401, json={"error": {"code": "invalid_api_key", "message": "Incorrect key sk-abc"}})
    assert probe._error(r) == "HTTP 401 (invalid_api_key)"


def _claude_body() -> dict:
    # The documented Messages API shape, not a recorded live answer.
    return {
        "model": "claude-x", "stop_reason": "end_turn",
        "usage": {"server_tool_use": {"web_search_requests": 1}},
        "content": [
            {"type": "server_tool_use", "name": "web_search", "input": {"query": "best vada pav"}},
            {"type": "web_search_tool_result", "content": [
                {"type": "web_search_result", "url": "https://example.com/a"},
                {"type": "web_search_result", "url": "https://other.in/b"}]},
            {"type": "web_search_tool_result", "content": {
                "type": "web_search_tool_result_error", "error_code": "max_uses_exceeded"}},
            {"type": "text", "text": "Try "},
            {"type": "text", "text": "Ashok Vada Pav", "citations": [
                {"type": "web_search_result_location", "url": "https://example.com/a", "title": "A", "cited_text": "..."}]},
        ],
    }


def test_claude_citation_spans_point_at_the_cited_block():
    parsed = probe.parse_anthropic(_claude_body())
    (c,) = parsed["citations"]
    assert parsed["text"][c["start"]:c["end"]] == "Ashok Vada Pav"
    assert parsed["cited_pages"] == ["https://example.com/a"]
    assert parsed["consulted_pages"] == ["https://example.com/a", "https://other.in/b"]


def test_claude_counts_billed_searches_and_reports_failed_ones():
    parsed = probe.parse_anthropic(_claude_body())
    assert parsed["search_calls"] == 1
    assert parsed["search_errors"] == ["max_uses_exceeded"]


def test_keys_go_in_headers_only():
    settings = SimpleNamespace(anthropic_api_key="k-a", openai_api_key="k-o", mistral_api_key="k-m",
                               groq_api_key="k-g", openai_base_url="https://api.openai.com/v1")
    for provider, key in (("anthropic", "k-a"), ("openai", "k-o"), ("mistral", "k-m"), ("groq", "k-g")):
        url, headers, body = probe.build_request(
            provider, "q", settings=settings, model="m", city="Mumbai", tool_choice="required")
        assert key in "".join(headers.values())
        assert key not in url + str(body)


def test_mistral_reference_points_at_the_text_before_it():
    # The documented Conversations API shape, not a recorded live answer.
    parsed = probe.parse_mistral({
        "usage": {"connectors": {"web_search": 1}},
        "outputs": [
            {"type": "tool.execution", "name": "web_search"},
            {"type": "message.output", "content": [
                {"type": "text", "text": "Hello. "},
                {"type": "text", "text": "Ashok is popular"},
                {"type": "tool_reference", "tool": "web_search", "title": "A", "url": "https://example.com/a", "source": "brave"}]}],
    })
    (c,) = parsed["citations"]
    assert parsed["text"][c["start"]:c["end"]] == "Ashok is popular"
    assert parsed["search_calls"] == 1


def test_mistral_plain_string_answer_has_no_citations():
    parsed = probe.parse_mistral({"outputs": [{"type": "message.output", "content": "Hi"}]})
    assert parsed["text"] == "Hi" and parsed["cited_pages"] == []


def test_groq_markers_without_a_page_are_counted_not_cited():
    parsed = probe.parse_groq({"choices": [{"message": {"content": "Ashok 【2†L6-L10】 is popular"}}]})
    assert parsed["unmapped_markers"] == 1
    assert parsed["cited_pages"] == []


def test_tavily_markers_map_to_numbered_results():
    parsed = probe.parse_tavily({
        "search": {"results": [{"url": "https://example.com/a", "title": "A"}, {"url": "https://other.in/b"}]},
        "answer": {"choices": [{"message": {"content": "Ashok [2] and Aaram [7]"}}]},
    })
    assert parsed["cited_pages"] == ["https://other.in/b"]
    assert parsed["consulted_pages"] == ["https://example.com/a", "https://other.in/b"]
    assert parsed["unmapped_markers"] == 1
