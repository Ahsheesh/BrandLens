"""Truth Check and rival discovery end to end over an offline run: API, gap, recommendation, bundle."""

import pytest
from fastapi.testclient import TestClient

from app import paths
from app.brands.registry import get_brand
from app.pipeline.runner import run_pipeline
from app.tracking import store
from app.tracking.bundle import build_bundle, verify_bundle

BRAND = "gajanan_vada_pav"
FACTS = {
    "areas": ["Thane"], "hours": {"open": "07:00", "close": "22:00"},
    "prices": [{"item": "vada pav", "min": 20}], "services": [{"name": "home delivery", "offered": False}],
}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    from app.interface.main import app

    return TestClient(app)


def test_empty_brand(client):
    assert client.get(f"/brands/{BRAND}/facts").json()["areas"] == []
    body = client.get(f"/brands/{BRAND}/truth-check").json()
    assert body["run_id"] is None and body["confirmed"] is False and body["facts"] == []
    assert client.get(f"/brands/{BRAND}/rivals").json()["rivals"] == []
    assert client.get("/brands/nope/facts").status_code == 404
    assert client.get(f"/brands/{BRAND}/truth-check?run=nope").status_code == 404


def test_wrong_facts_become_a_gap_a_recommendation_and_a_verifiable_bundle(client):
    plain = run_pipeline(BRAND, providers="synthetic", samples=3, round=1)
    assert "confirmed_facts" not in plain and plain["unscored_observation_count"] == 0

    saved = client.put(f"/brands/{BRAND}/facts", json=FACTS)
    assert saved.status_code == 200 and len(saved.json()["fact_questions"]) == 4
    snap = run_pipeline(BRAND, providers="synthetic", samples=3, round=1)
    # same scored answers, same score: fact questions never touch the metrics
    assert snap["unscored_observation_count"] == 12
    assert snap["comparability_key"] == plain["comparability_key"]
    assert snap["analysis_result"] == plain["analysis_result"]

    body = client.get(f"/brands/{BRAND}/truth-check").json()
    assert body["by_name_answers"] == 12
    hours = next(f for f in body["facts"] if f["fact"] == "hours")
    assert hours["stated"] == 12 and 0 < hours["wrong_share"] <= 1 and hours["examples"]

    gaps = [g for g in snap["gaps"] if g["gap_type"] == "representation"]
    assert "hours" in {g["detail"]["fact"] for g in gaps}
    recs = [r for r in snap["recommendations"] if r["gap_id"] in {g["gap_id"] for g in gaps}]
    assert recs and recs[0]["action"] == "correct_outdated_description"
    assert recs[0]["confidence_method"] == "score_test"
    assert len(snap["recommendations"]) <= 10

    for run in store.load_snapshots(BRAND):
        answers = store.load_observations(BRAND, run["run_id"])
        report = verify_bundle(build_bundle(run, answers, current_alias_table=get_brand(BRAND).alias_table()))
        assert report["ok"], report["checks"]


def test_invalid_facts_and_admin_lock(client, monkeypatch):
    bad = client.put(f"/brands/{BRAND}/facts", json={"hours": {"open": "7", "close": "9"}})
    assert bad.status_code == 422 and "07:00" in bad.json()["detail"]
    monkeypatch.setenv("ADMIN_TOKEN", "t")
    assert client.put(f"/brands/{BRAND}/facts", json=FACTS).status_code == 401
    assert client.post(f"/brands/{BRAND}/rivals", json={"name": "X Shop", "choice": "track"}).status_code == 401
    assert client.put(f"/brands/{BRAND}/facts", json=FACTS, headers={"X-Admin-Token": "t"}).status_code == 200


def test_track_dismiss_and_undo(client):
    run_pipeline(BRAND, providers="synthetic", samples=3, round=1)
    first, second = client.get(f"/brands/{BRAND}/rivals").json()["rivals"][:2]

    def choose(name, choice):
        res = client.post(f"/brands/{BRAND}/rivals", json={"name": name, "choice": choice})
        assert res.status_code == 200, res.text
        return res.json()

    own = client.get(f"/brands/{BRAND}/snapshots/latest").json()["metrics_v2"]["entities"]["self"]
    after = choose(first["name"], "track")
    assert after["added"] == [first["name"]] and first["name"] not in {r["name"] for r in after["rivals"]}
    # the tracked count is the count that was suggested
    latest = client.get(f"/brands/{BRAND}/snapshots/latest").json()
    metrics, rival_id = latest["metrics_v2"], first["name"].lower().replace(" ", "_")
    assert metrics["entities"][rival_id]["named"] == first["answers"]
    # the older run shows its real name, and the brand's own index hasn't moved
    assert latest["entities"][rival_id] == first["name"]
    assert metrics["entities"]["self"]["vi"] == own["vi"]
    after = choose(second["name"], "dismiss")
    assert after["dismissed"] == [second["name"]]
    choose(first["name"], "reset")
    names = {r["name"] for r in choose(second["name"], "reset")["rivals"]}
    assert {first["name"], second["name"]} <= names
    assert client.post(f"/brands/{BRAND}/rivals", json={"name": "Ashok Vada Pav", "choice": "track"}).status_code == 422
