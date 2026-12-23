import importlib.util
from pathlib import Path
from types import SimpleNamespace

import httpx

_PATH = Path(__file__).resolve().parents[3] / "scripts" / "probe_web_search.py"
_spec = importlib.util.spec_from_file_location("probe_web_search", _PATH)
probe = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(probe)


def test_pick_questions_spreads_over_intents():
    qs = [SimpleNamespace(intent_type=i, text=t) for i, t in [("a", "a1"), ("a", "a2"), ("b", "b1")]]
    assert [q.text for q in probe.pick_questions(qs, 2)] == ["a1", "b1"]


def test_error_summary_never_carries_the_provider_message():
    r = httpx.Response(401, json={"error": {"code": "invalid_api_key", "message": "Incorrect key sk-abc"}})
    exc = httpx.HTTPStatusError("Incorrect key sk-abc", request=httpx.Request("POST", "https://x.example"), response=r)
    assert probe.error_text(exc) == "HTTP 401 (invalid_api_key)"
