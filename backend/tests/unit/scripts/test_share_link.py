"""The share link refuses an unlocked app. No tunnel is started here."""

import importlib.util
from pathlib import Path

import httpx
import pytest

_SPEC = importlib.util.spec_from_file_location("share_link", Path(__file__).resolve().parents[3] / "scripts" / "share_link.py")
share = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(share)

TOKEN = "a-long-admin-token-0123"


@pytest.fixture
def started(monkeypatch):
    calls = []
    monkeypatch.setattr(share.subprocess, "run", lambda *a, **k: calls.append((a, k)) or type("R", (), {"returncode": 0})())
    monkeypatch.setattr(share.shutil, "which", lambda name: f"/usr/bin/{name}")
    monkeypatch.setenv("ADMIN_TOKEN", TOKEN)
    monkeypatch.setenv("GEMINI_API_KEY", "KEYSECRET")
    return calls


def _app(monkeypatch, admin_locked):
    def get(url, **kwargs):
        if admin_locked is None:
            raise httpx.ConnectError("no")
        return httpx.Response(200, json={"status": "ok", "admin_locked": admin_locked})

    monkeypatch.setattr(httpx, "get", get)


@pytest.mark.parametrize("token,message", [("", "not set"), ("short", "shorter than")])
def test_refuses_without_a_good_token(monkeypatch, started, capsys, token, message):
    monkeypatch.setenv("ADMIN_TOKEN", token)
    _app(monkeypatch, True)
    assert share.main([]) == 1 and not started
    assert message in capsys.readouterr().out


@pytest.mark.parametrize("state,message", [(False, "not locked"), (None, "did not answer")])
def test_refuses_when_the_running_app_is_not_locked(monkeypatch, started, capsys, state, message):
    _app(monkeypatch, state)
    assert share.main([]) == 1 and not started
    assert message in capsys.readouterr().out


def test_an_html_page_is_not_taken_for_a_lock(monkeypatch, started, capsys):
    monkeypatch.setattr(httpx, "get", lambda url, **k: httpx.Response(200, text="<!doctype html>"))
    assert share.main([]) == 1 and not started


@pytest.mark.parametrize("target", ["http://192.168.1.5:8080", "https://example.com", "http://localhost:8080/api"])
def test_only_this_computer(monkeypatch, started, target):
    _app(monkeypatch, True)
    assert share.main(["--target", target]) == 1 and not started


def test_starts_the_tunnel_without_passing_secrets_on(monkeypatch, started, capsys):
    _app(monkeypatch, True)
    assert share.main([]) == 0
    [(args, kwargs)] = started
    assert args[0] == ["cloudflared", "tunnel", "--no-autoupdate", "--url", "http://localhost:8080"]
    assert TOKEN not in str(args) + str(kwargs["env"]) and "KEYSECRET" not in str(kwargs["env"])
    assert TOKEN not in capsys.readouterr().out


def test_the_docker_command():
    assert share.command("http://localhost:8080", docker=True) == [
        "docker", "run", "--rm", "--network", "host", share.IMAGE,
        "tunnel", "--no-autoupdate", "--url", "http://localhost:8080",
    ]
