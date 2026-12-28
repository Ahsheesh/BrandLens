"""scripts/check_setup.py with made-up settings: no network, and no key in the output."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import httpx
import pytest

from app import paths
from app.collection import trace
from app.config.settings import Settings

_SPEC = importlib.util.spec_from_file_location(
    "check_setup", Path(__file__).resolve().parents[3] / "scripts" / "check_setup.py"
)
check_setup = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(check_setup)

SECRET = "made-up-value-123456"


@pytest.fixture(autouse=True)
def no_real_settings(monkeypatch, tmp_path):
    for name in Settings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)


def test_report_says_what_is_set_and_what_is_missing():
    settings = Settings(groq_api_key=SECRET, database_url=f"postgresql://u:{SECRET}@db/x")
    text = "\n".join(check_setup.report(settings) + check_setup.warnings(settings, {}))
    assert "[set]     Groq\n" in text + "\n"
    assert "[not set] Google Gemini: add GEMINI_API_KEY" in text
    assert "add TAVILY_API_KEY (free" in text
    assert SECRET not in text and SECRET[:6] not in text


def test_warnings_about_settings_that_cannot_work_together():
    settings = Settings(x_api_key=SECRET, ig_user_id="1", copy_provider="gemini", meta_app_id="app")
    text = "\n".join(check_setup.warnings(settings, {"CORS_ORIGIN_REGEX": ".*"}))
    for expected in ("X_API_SECRET", "ADMIN_TOKEN", "PUBLIC_BASE_URL", "GEMINI_API_KEY is not set", "every website",
                     "SECRET_KEY and OAUTH_REDIRECT_BASE"):
        assert expected in text
    assert SECRET not in text
    assert check_setup.warnings(Settings(), {}) == []


@pytest.mark.parametrize(
    ("status", "words"), [(401, "key refused"), (429, "limit reached"), (503, "had a problem")]
)
def test_live_check_reports_in_plain_words_and_logs_the_request(monkeypatch, status, words):
    monkeypatch.setenv("GROQ_API_KEY", SECRET)

    class Refusing:
        model = "some-model"

        def query(self, prompt, params):
            request = httpx.Request("POST", "https://example.invalid")
            raise httpx.HTTPStatusError(SECRET, request=request, response=httpx.Response(status, request=request))

    text = "\n".join(check_setup.live_check(lambda provider_id: Refusing()))
    assert words in text and SECRET not in text
    assert [c["purpose"] for c in trace.load()] == [trace.SETUP_CHECK]


def test_without_live_nothing_is_sent(monkeypatch, capsys):
    def no_network(*_args, **_kwargs):
        raise AssertionError("a request was made")

    monkeypatch.setenv("GEMINI_API_KEY", SECRET)
    monkeypatch.setattr(httpx.Client, "send", no_network)
    assert check_setup.main([]) == 0
    assert SECRET not in capsys.readouterr().out
