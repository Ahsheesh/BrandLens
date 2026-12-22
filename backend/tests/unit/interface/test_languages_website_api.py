import importlib
import sys

import pytest
from fastapi.testclient import TestClient

from app import paths

BRAND = "gajanan_vada_pav"


@pytest.fixture
def main(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    for key in ("GEMINI_API_KEY", "GROQ_API_KEY"):
        monkeypatch.setenv(key, "")
    sys.modules.pop("app.interface.main", None)
    module = importlib.import_module("app.interface.main")
    yield module
    sys.modules.pop("app.interface.main", None)


@pytest.fixture
def client(main):
    return TestClient(main.app)


def test_language_check_from_setup_to_answers(main, client):
    before = client.get(f"/brands/{BRAND}/languages").json()
    assert before["check"] is None and before["can_draft"] is False and before["services"][0]["provider_id"] == "synthetic"
    job = client.post(f"/brands/{BRAND}/languages/check", json={"samples": 1}).json()
    main.jobs._queues["language_check"].join()
    assert client.get(f"/jobs/{job['job_id']}").json()["status"] == "completed"
    check = client.get(f"/brands/{BRAND}/languages").json()["check"]
    assert {c["language"] for c in check["contrasts"]} == {"hi", "mr"}
    answers = client.get(f"/brands/{BRAND}/languages/{check['check_id']}/answers").json()
    assert {a["language"] for a in answers} == {"en", "hi", "mr"}


def test_website_check_and_code(main, client):
    assert client.get(f"/brands/{BRAND}/website").json()["code"]["business"] is None
    client.put(f"/brands/{BRAND}/facts", json={"areas": ["Thane"]})
    client.post(f"/brands/{BRAND}/website")
    main.jobs._queues["website_check"].join()
    body = client.get(f"/brands/{BRAND}/website").json()
    assert body["check"]["data_origin"] == "synthetic" and body["last_url"] is None
    assert '"url"' not in body["code"]["business"]  # the practice address must not end up in real code
    assert [f["native_checked"] for f in body["code"]["faqs"]] == [True, False, False]


def test_errors_and_the_demo_lock(client, monkeypatch):
    for path in ("languages", "website"):
        assert client.get(f"/brands/nope/{path}").status_code == 404
        assert client.get(f"/brands/{BRAND}/{path}?check_id=x").status_code == 404
    assert client.get(f"/brands/{BRAND}/languages/.x/answers").status_code == 404
    assert client.post(f"/brands/{BRAND}/languages/check", json={"provider_id": "nope"}).status_code == 422
    assert client.post(f"/brands/{BRAND}/languages/draft").status_code == 422
    assert client.post(f"/brands/{BRAND}/website", json={"url": "localhost"}).status_code == 422
    monkeypatch.setenv("ADMIN_TOKEN", "t")
    setup = {"names": [], "translations": []}
    assert client.post(f"/brands/{BRAND}/website", json={"url": "a.example"}).status_code in (401, 403)
    assert client.post(f"/brands/{BRAND}/languages/draft").status_code in (401, 403)
    assert client.post(f"/brands/{BRAND}/languages/check", json={"provider_id": "groq"}).status_code in (401, 403)
    assert client.put(f"/brands/{BRAND}/languages", json=setup).status_code in (401, 403)
    assert client.post(f"/brands/{BRAND}/languages/check").status_code == 202
