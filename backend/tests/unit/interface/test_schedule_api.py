"""Schedule and request-log routes over the real app and a temporary DATA_DIR."""

import sys
import time

from tests.unit.interface.test_demo_lock import PILOT, TOKEN, locked, open_  # noqa: F401 - fixtures

BODY = {"cadence": "weekly", "weekday": 1, "hour": 8, "timezone": "Asia/Kolkata", "providers": "synthetic", "samples": 2}


def test_schedule_round_trip(open_):  # noqa: F811
    url = f"/brands/{PILOT}/schedule"
    assert open_.get(url).json() is None
    saved = open_.put(url, json=BODY)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["next_run_at"].endswith("02:30:00+00:00") and body["live"] is False
    assert body["requests_per_run"] % 2 == 0 and body["requests_per_run"] > 0
    assert open_.get(url).json() == body
    assert open_.put(url, json={**BODY, "timezone": "Nowhere"}).status_code == 422
    assert open_.put(url, json={**BODY, "hour": 25}).status_code == 422
    assert open_.put("/brands/nope/schedule", json=BODY).status_code == 404
    assert open_.delete(url).json() == {"brand_key": PILOT, "deleted": True}
    assert open_.get(url).json() is None


def test_changing_a_schedule_needs_the_token(locked):  # noqa: F811
    url = f"/brands/{PILOT}/schedule"
    assert locked.put(url, json=BODY).status_code == 401 and locked.delete(url).status_code == 401
    assert locked.put(url, json=BODY, headers={"X-Admin-Token": TOKEN}).status_code == 200
    assert locked.get(url).status_code == 200


def test_too_many_requests_a_day_is_refused(open_, monkeypatch):  # noqa: F811
    monkeypatch.setenv("GROQ_API_KEY", "gsk-test")
    refused = open_.put(f"/brands/{PILOT}/schedule", json={**BODY, "providers": "groq", "samples": 10})
    assert refused.status_code == 409 and "limit is 100" in refused.json()["detail"]


def test_a_due_schedule_produces_a_stored_run(open_):  # noqa: F811
    from datetime import datetime

    main = sys.modules["app.interface.main"]
    due = open_.put(f"/brands/{PILOT}/schedule", json=BODY).json()["next_run_at"]
    main.scheduler.tick(datetime.fromisoformat(due))
    schedule = open_.get(f"/brands/{PILOT}/schedule").json()
    job_id = schedule["last_job_id"]
    for _ in range(200):
        job = open_.get(f"/jobs/{job_id}").json()
        if job["status"] in ("completed", "failed", "partial"):
            break
        time.sleep(0.05)
    assert job["status"] == "completed" and job["trigger"] == "schedule"
    assert open_.get(f"/brands/{PILOT}/schedule").json()["last_status"] == "completed"
    assert open_.get(f"/brands/{PILOT}/snapshots/latest").json()["run_id"] == job["run_id"]
    calls = open_.get(f"/brands/{PILOT}/snapshots/{job['run_id']}/calls").json()
    assert calls["summary"] == [] and calls["calls"] == []  # practice data sends no request
    assert open_.get(f"/brands/{PILOT}/snapshots/nope/calls").status_code == 404
