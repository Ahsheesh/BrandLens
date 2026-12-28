"""The live limit check, with the network faked. It has not been run against the real services here."""

import importlib.util
from pathlib import Path

import httpx
import pytest

from app import paths
from app.collection import trace
from app.collection.providers import openai_compat

_SPEC = importlib.util.spec_from_file_location("live_limits", Path(__file__).resolve().parents[3] / "scripts" / "live_limits.py")
live_limits = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(live_limits)

KEYS = {"GEMINI_API_KEY": "GEMKEYSECRET", "GROQ_API_KEY": "GROQKEYSECRET", "TAVILY_API_KEY": "TAVKEYSECRET"}


@pytest.fixture(autouse=True)
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    openai_compat.reset_budgets()
    for name, value in KEYS.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("DAILY_REQUEST_LIMITS", raising=False)


def _network(monkeypatch, statuses=None):
    """Every request answers, except hosts named in `statuses`."""
    sent = []

    def post(url, **kwargs):
        sent.append(url)
        request = httpx.Request("POST", url)
        host = request.url.host.split(".")[-2]  # googleapis / groq / tavily
        headers = {}
        if host == "groq":
            headers = {
                "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "97",
                "x-ratelimit-reset-requests": "14m24s", "x-ratelimit-limit-tokens": "8000",
                "x-ratelimit-remaining-tokens": "7000", "x-ratelimit-reset-tokens": "7s", "retry-after": "30",
            }
        if status := (statuses or {}).get(host):
            return httpx.Response(status, request=request, headers=headers, text="MARKERERROR")
        body = {
            "googleapis": {"candidates": [{"content": {"parts": [{"text": "MARKERANSWER"}]}}]},
            "groq": {"choices": [{"message": {"content": "MARKERANSWER"}, "finish_reason": "stop"}],
                     "usage": {"total_tokens": 50}},
            "tavily": {"results": [{"url": "https://x.example", "content": "MARKERANSWER"}]},
        }[host]
        return httpx.Response(200, request=request, headers=headers, json=body)

    monkeypatch.setattr(httpx, "post", post)
    return sent


def test_few_requests_all_logged_and_no_answer_or_key_printed(monkeypatch):
    sent = _network(monkeypatch)
    lines, count, ok = live_limits.run(sleep=lambda _s: None)
    report = "\n".join(lines)
    assert ok and count == len(sent) == 7
    calls = trace.load()
    assert [c["provider_id"] for c in calls] == ["gemini"] * 3 + ["groq"] * 3 + ["tavily"]
    assert {c["purpose"] for c in calls} == {"limit_check"}
    assert "requests 97 of 100 left, resets in 14m24s" in report and "tokens 7000 of 8000 left" in report
    for secret in ("MARKERANSWER", "SECRET", "https:"):
        assert secret not in report


def test_a_refusal_stops_that_service_only(monkeypatch):
    sent = _network(monkeypatch, {"groq": 429})
    lines, count, ok = live_limits.run(sleep=lambda _s: None)
    report = "\n".join(lines)
    assert not ok and count == len(sent) == 5
    assert "request 1: rate limited (HTTP 429), asks to wait 30s" in report
    assert "MARKERERROR" not in report and "SECRET" not in report


def test_nothing_is_sent_without_a_key_or_room_today(monkeypatch):
    sent = _network(monkeypatch)
    for name in KEYS:
        monkeypatch.setenv(name, "")
    assert live_limits.run()[1:] == (0, True) and not sent
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setenv("DAILY_REQUEST_LIMITS", "gemini=2")
    lines, count, _ok = live_limits.run()
    assert count == 0 and not sent and "  skipped: no room left in today's requests" in lines


def test_it_needs_the_opt_in(monkeypatch, capsys):
    sent = _network(monkeypatch)
    monkeypatch.delenv("RUN_LIVE_TESTS", raising=False)
    assert live_limits.main() == 2 and not sent
    assert "RUN_LIVE_TESTS=1" in capsys.readouterr().out
