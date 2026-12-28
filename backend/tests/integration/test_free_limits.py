"""Live check of the free Gemini, Groq and Tavily limits (scripts/live_limits.py). Opt-in: runs only with
RUN_LIVE_TESTS=1 and at least one of those keys; `pytest -s` shows the report. Sends a few real requests."""

import importlib.util
import os
from pathlib import Path

import pytest

from app.config.settings import Settings

_SPEC = importlib.util.spec_from_file_location("live_limits", Path(__file__).resolve().parents[2] / "scripts" / "live_limits.py")
live_limits = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(live_limits)


@pytest.mark.skipif(os.environ.get("RUN_LIVE_TESTS") != "1", reason="live test: set RUN_LIVE_TESTS=1")
def test_the_free_limits_allow_a_few_requests():
    settings = Settings()
    if not any(getattr(settings, f"{a}_api_key") for a in live_limits.REQUESTS):
        pytest.skip("no Gemini, Groq or Tavily key")
    lines, sent, ok = live_limits.run()
    print("\n".join(lines))
    assert ok, "a request was refused; the report says which"
    assert sent <= sum(live_limits.REQUESTS.values())
