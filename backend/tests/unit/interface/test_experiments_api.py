"""Experiments and the weekly brief over HTTP, on practice data."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import paths

BRAND = "gajanan_vada_pav"
ROOT = f"/brands/{BRAND}"


@pytest.fixture
def client(tmp_path, monkeypatch):
    from app.interface import main

    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    return TestClient(main.app)


def test_plan_lock_and_stop(client):
    from app.pipeline.runner import run_pipeline

    assert client.get(f"{ROOT}/brief").json()["next"]["kind"] == "first_run"
    assert client.get(f"{ROOT}/experiments").json() == []
    snap = run_pipeline(BRAND, providers="synthetic", samples=2)
    body = {"surface": "answers", "recommendation_id": snap["recommendations"][0]["recommendation_id"]}
    plan = client.post(f"{ROOT}/experiments/plan", json=body).json()
    assert plan["requests"] == 6 * snap["observation_count"] and plan["planned_mde"]["method"] == "within_check"
    assert client.get(f"{ROOT}/experiments").json() == []  # a plan is not saved

    r = client.post(f"{ROOT}/experiments", json=body)
    assert r.status_code == 201 and r.json()["state"]["phase"] == "baseline"
    eid = r.json()["experiment_id"]
    again = client.post(f"{ROOT}/experiments", json=body)
    assert again.status_code == 422 and again.json()["detail"]["code"] == "already_testing"
    assert client.get(f"{ROOT}/brief").json()["next"]["kind"] == "experiment_check"
    assert client.post(f"{ROOT}/experiments/{eid}/fix").status_code == 409
    assert client.post(f"{ROOT}/experiments/{eid}/stop").json()["state"]["phase"] == "stopped"
    assert client.post(f"{ROOT}/experiments/{eid}/stop").status_code == 409
    assert client.post(f"{ROOT}/experiments/nope/stop").status_code == 404
    step = client.get(f"{ROOT}/brief").json()["next"]
    assert step["kind"] == "suggestion" and step["gap_id"]


def test_unknown_brand(client):
    assert client.get("/brands/nobody/brief").status_code == 404
    assert client.get("/brands/nobody/experiments").status_code == 404
