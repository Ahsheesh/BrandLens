"""Health, request limits, errors that don't repeat secrets, and deleting a business."""

from __future__ import annotations

import threading

from fastapi.testclient import TestClient

from app import paths
from app.interface import main
from app.interface.limits import MAX_BODY_BYTES

SHOP = {"name": "Test Bakery", "category": "bakery", "cities": ["Pune"], "competitors": ["Other Bakery"]}


def _client(tmp_path, monkeypatch) -> TestClient:
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    monkeypatch.setenv("ADMIN_TOKEN", "")
    return TestClient(main.app)


def test_health_says_whether_storage_works(tmp_path, monkeypatch):
    client = _client(tmp_path, monkeypatch)
    assert client.get("/health").json() == {"status": "ok", "storage": "files", "admin_locked": False}
    monkeypatch.setattr(paths, "writable", lambda: False)
    broken = client.get("/health")
    assert broken.status_code == 503 and broken.json()["status"] == "error"


def test_validation_errors_do_not_repeat_what_was_sent(tmp_path, monkeypatch):
    client = _client(tmp_path, monkeypatch)
    r = client.put("/brands/x/accounts/x", json={"fields": "secret-token-123"})
    assert r.status_code == 422 and "secret-token-123" not in r.text
    assert r.json()["detail"][0]["loc"] == ["body", "fields"]


def test_oversized_requests_are_refused(tmp_path, monkeypatch):
    client = _client(tmp_path, monkeypatch)
    big = b"x" * (MAX_BODY_BYTES + 1)
    assert client.post("/brands", content=big).status_code == 413
    assert client.post("/brands", content=iter([big])).status_code == 413  # sent without a length
    assert client.post("/brands", content=iter([b'{"name":', b'"a"}'])).status_code == 422


def test_deleting_a_business_removes_its_jobs_and_waits_for_running_ones(tmp_path, monkeypatch):
    client = _client(tmp_path, monkeypatch)
    key = client.post("/brands", json=SHOP).json()["brand_key"]
    started, release = threading.Event(), threading.Event()

    def task(_progress):
        started.set()
        release.wait(10)
        return {}

    job = main.jobs.submit_task(key, kind="website_check", fn=task)
    assert started.wait(10)
    assert client.delete(f"/brands/{key}").status_code == 409
    release.set()
    for _ in range(200):
        if not main.jobs.busy(key):
            break
        threading.Event().wait(0.02)
    assert client.delete(f"/brands/{key}").status_code == 200
    assert client.get(f"/jobs/{job['job_id']}").status_code == 404
    assert client.get("/jobs", params={"brand_key": key}).json() == []
    assert not (tmp_path / "jobs" / f"{job['job_id']}.json").exists()


def test_job_errors_hide_paths():
    from app.interface.jobs import _error_text

    error = _error_text(PermissionError(13, "Permission denied", "/srv/data/brands.json"))
    assert error == "PermissionError: Permission denied"
