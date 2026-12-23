import importlib
import sys
import threading

import pytest
from fastapi.testclient import TestClient

from app import paths

BRAND = "gajanan_vada_pav"


@pytest.fixture
def main(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    sys.modules.pop("app.interface.main", None)
    module = importlib.import_module("app.interface.main")
    yield module
    sys.modules.pop("app.interface.main", None)


@pytest.fixture
def client(main):
    return TestClient(main.app)


def _finish(main):
    main.jobs._queues["source_check"].join()


def test_from_no_check_to_a_map_with_its_answers(main, client):
    empty = client.get(f"/brands/{BRAND}/source-map").json()
    assert empty["check"] is None and empty["checks"] == [] and empty["question_count"] > 0

    job = client.post(f"/brands/{BRAND}/source-map").json()
    _finish(main)
    done = client.get(f"/jobs/{job['job_id']}").json()
    assert (done["kind"], done["status"]) == ("source_check", "completed")

    body = client.get(f"/brands/{BRAND}/source-map").json()
    check = body["check"]
    assert [c["check_id"] for c in body["checks"]] == [check["check_id"]]
    assert all((p["status"] == "gap") == (p["gap_id"] is not None) == (p["recommendation_id"] is not None) for p in check["pages"])
    answers = client.get(f"/brands/{BRAND}/source-map/{check['check_id']}/answers").json()
    cited = {c["page_id"] for a in answers for c in a["citations"]}
    assert cited == {p["page_id"] for p in check["pages"]}
    # A source check is not a run: the brand still has no results.
    assert client.get(f"/brands/{BRAND}/snapshots").json() == []


def test_unknown_things_are_404_or_422(client):
    assert client.get("/brands/nope/source-map").status_code == 404
    assert client.get(f"/brands/{BRAND}/source-map?check_id=src-x").status_code == 404
    assert client.get(f"/brands/{BRAND}/source-map/src-x/answers").status_code == 404
    assert client.get(f"/brands/{BRAND}/source-map/.hidden/answers").status_code == 404
    assert client.post(f"/brands/{BRAND}/source-map", json={"provider_id": "nope"}).status_code == 422
    assert client.post(f"/brands/{BRAND}/source-map", json={"samples": 9}).status_code == 422


def test_a_live_check_needs_the_admin_token_when_one_is_set(client, monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "t")
    assert client.post(f"/brands/{BRAND}/source-map", json={"provider_id": "groq-search"}).status_code in (401, 403)
    assert client.post(f"/brands/{BRAND}/source-map", json={"provider_id": "demo"}).status_code == 202


def test_a_running_check_is_not_started_twice_and_can_be_cancelled(main, client, monkeypatch):
    from app.pipeline import source_check

    started, go_on = threading.Event(), threading.Event()

    def slow(brand_key, *, provider_id, samples, on_progress):
        started.set()
        go_on.wait(5)
        on_progress("next", 1, 2)
        raise AssertionError("a cancelled check must stop here")

    monkeypatch.setattr(source_check, "run_source_check", slow)
    first = client.post(f"/brands/{BRAND}/source-map").json()
    assert started.wait(5)
    assert client.post(f"/brands/{BRAND}/source-map").json()["job_id"] == first["job_id"]
    client.post(f"/jobs/{first['job_id']}/cancel")
    go_on.set()
    _finish(main)
    assert client.get(f"/jobs/{first['job_id']}").json()["status"] == "cancelled"


def test_services_say_whether_they_were_tried_live(client):
    services = {s["provider_id"]: s for s in client.get("/source-services").json()}
    assert services["demo"]["configured"] and not services["demo"]["live"]
    assert not any(s["tested"] for s in services.values() if s["live"])


def test_answers_mark_statements_that_conflict_with_the_confirmed_facts(main, client, monkeypatch):
    client.post(f"/brands/{BRAND}/source-map")
    _finish(main)
    check_id = client.get(f"/brands/{BRAND}/source-map").json()["check"]["check_id"]
    url = f"/brands/{BRAND}/source-map/{check_id}/answers"
    text = "Gajanan Vada Pav is a good choice.\nGajanan Vada Pav is open from 1 pm to 5 pm."
    stored = {**main.source_store.load_answers(BRAND, check_id)[0], "response_text": text, "mentions": [], "citations": []}
    monkeypatch.setattr(main.source_store, "load_answers", lambda *_: [stored])
    assert client.get(url).json()[0]["wrong_facts"] == []  # nothing confirmed yet

    assert client.put(f"/brands/{BRAND}/facts", json={"hours": {"open": "07:00", "close": "22:00"}}).status_code == 200
    (wrong,) = client.get(url).json()[0]["wrong_facts"]
    assert wrong["fact"] == "hours"
    assert text[wrong["start"] : wrong["end"]].strip() == "Gajanan Vada Pav is open from 1 pm to 5 pm."
