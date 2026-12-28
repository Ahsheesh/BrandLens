"""Smoke tests for the HTTP API with the brands/store/provider/pipeline modules faked.

The fakes are injected into sys.modules (and onto their parent packages) before
`app.interface.main` is imported, so these tests don't depend on those modules' internals.
"""

from __future__ import annotations

import importlib
import sys
import threading
import time
import types
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.tracking.snapshot import legacy_run_id

NEW_RECORD = {
    "brand_key": "gajanan_vada_pav",
    "brand": "Gajanan Vada Pav",
    "run_id": "run-new",
    "status": "partial",
    "data_origin": "synthetic",
    "providers": ["synthetic"],
    "comparability_key": "abc",
    "collection_started_at": "2026-09-20T10:00:00+00:00",
    "collection_completed_at": "2026-09-20T10:05:00+00:00",
    "collection_span_days": 0,
    "query_set_content_hash": "h",
    "query_set_template_version": "v1",
    "sampling_config": {"temperature": None, "system_prompt": None, "samples_per_query": 1},
    "observation_count": 1,
    "mentioned_count": 1,
    "cluster_count": 1,
    "analysis_result": {
        "coverage": 1.0, "prominence": 1.0, "share_of_voice": 1.0, "composite_score": 90.0,
        "ci_low": 80.0, "ci_high": 95.0, "per_provider_coverage": [],
    },
    "gaps": [],
    "recommendations": [],
    "admission": {
        "admissible": True, "status": "admitted", "reasons": [], "query_coverage": 1.0,
        "sample_completeness": 1.0, "missing_query_ids": [], "missing_providers": [],
        "collection_span_days": 0, "policy_version": "v0",
    },
    "entities": {"self": "Gajanan Vada Pav"},
    "raw_observations": [{"observation_id": "synthetic:q0-s0", "query_id": "q0", "response_text": "..."}],
}

LEGACY_RECORD = {
    "brand_key": "old_brand",
    "brand": "Old Brand",
    "collected_at": "2026-09-02T15:00:00+00:00",
    "query_set_content_hash": "h",
    "query_set_template_version": "v1",
    "sampling_config": {"temperature": None, "system_prompt": None, "samples_per_query": 2},
    "observation_count": 1,
    "mentioned_count": 0,
    "analysis_result": {
        "coverage": 0.0, "prominence": None, "share_of_voice": None, "composite_score": 0.0,
        "ci_low": 0.0, "ci_high": 0.0,
        "per_provider_coverage": [
            {"provider_id": "gemini", "coverage": 0.0, "observation_count": 1, "mentioned_count": 0}
        ],
    },
    "gaps": [{"gap_type": "PRESENCE", "evidence_refs": ["q0-s0"], "detail": {}, "is_inferred": False}],
    "raw_observations": [{"observation_id": "q0-s0", "query_text": "best vada pav", "response_text": "x",
                          "intent_type": "local", "model_version": "g", "mentions": []}],
}


@dataclass(frozen=True)
class _Params:
    brand: str


@dataclass(frozen=True)
class _Brand:
    brand_key: str
    params: _Params
    is_pilot: bool = True

    def entity_names(self) -> dict[str, str]:
        return {"self": self.params.brand}


@dataclass(frozen=True)
class _ProviderInfo:
    provider_id: str
    label: str
    configured: bool
    model: str | None
    kind: str


def _install(monkeypatch: pytest.MonkeyPatch, name: str, module: types.ModuleType) -> None:
    parent_name, _, child = name.rpartition(".")
    try:
        parent = importlib.import_module(parent_name)
    except ImportError:
        parent = types.ModuleType(parent_name)
        parent.__path__ = []  # mark as package
        monkeypatch.setitem(sys.modules, parent_name, parent)
    monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setattr(parent, child, module, raising=False)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    records = {"gajanan_vada_pav": [NEW_RECORD], "old_brand": [LEGACY_RECORD]}
    brands = [_Brand("gajanan_vada_pav", _Params("Gajanan Vada Pav")),
              _Brand("va_mayekar_opticians", _Params("V.A. Mayekar Opticians"))]

    store = types.ModuleType("app.tracking.store")
    store.load_snapshots = lambda key: list(records.get(key, []))
    store.get_snapshot = lambda key, run_id, include_raw=True: next(
        (r for r in records.get(key, []) if (r["run_id"] if "run_id" in r else legacy_run_id(r)) == run_id), None
    )
    store.legacy_inline_brands = list
    store.brand_keys_with_data = lambda: set(records)

    registry = types.ModuleType("app.brands.registry")
    registry.list_brands = lambda: list(brands)

    def get_brand(key):
        for b in brands:
            if b.brand_key == key:
                return b
        raise KeyError(key)

    def create_brand(spec):
        if not spec["competitors"]:
            raise ValueError("at least one competitor is required")
        b = _Brand("ashok_vada_pav", _Params(spec["name"]), is_pilot=False)
        brands.append(b)
        return b

    registry.get_brand = get_brand
    registry.create_brand = create_brand

    providers = types.ModuleType("app.collection.registry")
    providers.available_providers = lambda: [_ProviderInfo("synthetic", "Synthetic", True, None, "offline")]

    def resolve_provider_ids(spec):
        if spec == "groq":
            raise ValueError("provider 'groq' is not configured: set GROQ_API_KEY")
        return ["synthetic"]

    providers.resolve_provider_ids = resolve_provider_ids

    runner = types.ModuleType("app.pipeline.runner")
    runner.calls = []
    runner.gated = False  # when True, the fake waits (up to 5s) for a skip before scoring
    runner.started = threading.Event()
    runner.skipped = None

    def run_pipeline(
        brand_key, *, providers="auto", samples=3, round=None, record=False, on_progress=None,
        should_skip=None, on_provider=None,
    ):
        runner.calls.append({"providers": providers, "samples": samples, "round": round})
        on_progress("querying", 1, 2)
        if runner.gated:
            status = {"provider_id": "synthetic", "label": "Synthetic", "done": 1, "total": 2,
                      "succeeded": 1, "failed": 0, "state": "waiting", "note": "waiting 40s — rate limited",
                      "wait_seconds": 40}
            on_provider(status)
            runner.started.set()
            for _ in range(250):
                if should_skip("synthetic"):
                    break
                time.sleep(0.02)
            runner.skipped = should_skip("synthetic")
            on_provider({**status, "done": 2, "state": "skipped", "note": "skipped", "wait_seconds": None})
        on_progress("scoring", 2, 2)
        return {"run_id": "run-job", "status": "completed"}

    runner.run_pipeline = run_pipeline

    custom = types.ModuleType("app.querysets.custom")
    custom.get_questions = lambda brand: {"scored_count": 20}

    _install(monkeypatch, "app.tracking.store", store)
    _install(monkeypatch, "app.brands.registry", registry)
    _install(monkeypatch, "app.collection.registry", providers)
    _install(monkeypatch, "app.pipeline.runner", runner)
    _install(monkeypatch, "app.querysets.custom", custom)

    sys.modules.pop("app.interface.main", None)
    main = importlib.import_module("app.interface.main")
    main.fake_runner = runner
    try:
        yield TestClient(main.app)
    finally:
        sys.modules.pop("app.interface.main", None)


def test_health_and_providers(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok", "storage": "files", "admin_locked": False}
    assert client.get("/providers").json()[0]["provider_id"] == "synthetic"
    assert client.get("/openapi.json").status_code == 200


def test_brands_includes_registry_and_data_only_brands(client: TestClient) -> None:
    by_key = {b["brand_key"]: b for b in client.get("/brands").json()}
    assert by_key["gajanan_vada_pav"] == {
        "brand_key": "gajanan_vada_pav", "brand": "Gajanan Vada Pav", "has_data": True, "is_pilot": True,
        "question_count": 20,
    }
    assert by_key["va_mayekar_opticians"]["has_data"] is False
    assert by_key["old_brand"] == {
        "brand_key": "old_brand", "brand": "Old Brand", "has_data": True, "is_pilot": False, "question_count": None,
    }

    res = client.post("/brands", json={"name": "Ashok", "category": "vada pav", "competitors": []})
    assert res.status_code == 422 and "competitor" in res.json()["detail"]
    res = client.post("/brands", json={"name": "Ashok", "category": "vada pav", "competitors": ["Gajanan"]})
    assert res.status_code == 201 and res.json()["brand_key"] == "ashok_vada_pav"


def test_latest_snapshot_404_and_strips_raw_observations(client: TestClient) -> None:
    assert client.get("/brands/va_mayekar_opticians/snapshots/latest").status_code == 404
    res = client.get("/brands/gajanan_vada_pav/snapshots/latest")
    assert res.status_code == 200
    body = res.json()
    assert body["run_id"] == "run-new" and body["status"] == "partial"
    assert "raw_observations" not in body

    obs = client.get("/brands/gajanan_vada_pav/snapshots/run-new/observations").json()
    assert obs["raw_observations"][0]["provider_id"] == "synthetic"


def test_legacy_snapshot_normalized(client: TestClient) -> None:
    [snap] = client.get("/brands/old_brand/snapshots").json()
    assert "raw_observations" not in snap
    assert len(snap["run_id"]) == 40 and snap["status"] == "completed"
    assert snap["collection_started_at"] == snap["collection_completed_at"] == LEGACY_RECORD["collected_at"]
    assert snap["admission"]["policy_version"] == "legacy" and snap["admission"]["admissible"] is True
    assert snap["recommendations"] == [] and snap["data_origin"] == "live"
    assert snap["providers"] == ["gemini"] and snap["entities"] == {"self": "Old Brand"}
    assert snap["gaps"][0]["gap_id"].startswith("gap-")

    obs = client.get(f"/brands/old_brand/snapshots/{snap['run_id']}/observations").json()
    assert obs["raw_observations"][0]["query_id"] == "q0"
    assert obs["raw_observations"][0]["provider_id"] == "gemini"


def test_run_job_lifecycle(client: TestClient) -> None:
    assert client.post("/brands/nope/runs", json={}).status_code == 404
    res = client.post("/brands/gajanan_vada_pav/runs", json={"providers": "groq"})
    assert res.status_code == 422 and "GROQ_API_KEY" in res.json()["detail"]

    res = client.post("/brands/gajanan_vada_pav/runs", json={"providers": "synthetic", "samples": 1})
    assert res.status_code == 202
    job_id = res.json()["job_id"]
    for _ in range(100):
        job = client.get(f"/jobs/{job_id}").json()
        if job["status"] not in ("queued", "running"):
            break
        time.sleep(0.02)
    assert job["status"] == "completed" and job["run_id"] == "run-job" and job["done"] == job["total"] == 2
    assert client.get("/jobs/unknown").status_code == 404
    assert client.post("/jobs/unknown/cancel").status_code == 404
    assert client.post(f"/jobs/{job_id}/cancel").status_code == 409
    assert job["providers"] == []


def _wait_finished(client: TestClient, job_id: str) -> dict:
    for _ in range(250):
        job = client.get(f"/jobs/{job_id}").json()
        if job["status"] not in ("queued", "running"):
            return job
        time.sleep(0.02)
    raise AssertionError("job did not finish")


@pytest.mark.parametrize("provider_id", ["synthetic", None])
def test_skip_job(client: TestClient, provider_id) -> None:
    from app.interface import main

    main.fake_runner.gated = True
    first = client.post("/brands/gajanan_vada_pav/runs", json={"providers": "synthetic"}).json()
    assert main.fake_runner.started.wait(5)
    queued = client.post("/brands/gajanan_vada_pav/runs", json={"providers": "synthetic"}).json()

    assert client.post("/jobs/unknown/skip", json={"provider_id": None}).status_code == 404
    res = client.post(f"/jobs/{queued['job_id']}/skip", json={"provider_id": None})
    assert res.status_code == 409 and "cancel" in res.json()["detail"]
    assert client.post(f"/jobs/{queued['job_id']}/cancel").json()["status"] == "cancelled"

    running = client.get(f"/jobs/{first['job_id']}").json()
    assert running["providers"] == [{"provider_id": "synthetic", "label": "Synthetic", "done": 1, "total": 2,
                                     "succeeded": 1, "failed": 0, "state": "waiting",
                                     "note": "waiting 40s — rate limited", "wait_seconds": 40, "skip_reason": None}]
    assert client.post(f"/jobs/{first['job_id']}/skip", json={"provider_id": "groq"}).status_code == 422

    res = client.post(f"/jobs/{first['job_id']}/skip", json={"provider_id": provider_id})
    assert res.status_code == 200
    assert res.json()["message"] == ("Skipping Synthetic…" if provider_id else
                                     "Finishing now with the answers collected so far…")
    job = _wait_finished(client, first["job_id"])
    assert main.fake_runner.skipped is True
    assert job["status"] == "completed" and job["providers"][0]["state"] == "skipped"
    assert job["providers"][0]["wait_seconds"] is None
    assert client.post(f"/jobs/{first['job_id']}/skip", json={"provider_id": None}).status_code == 409


def test_run_without_round_lets_the_pipeline_pick_it(client: TestClient) -> None:
    from app.interface import main

    for body, expected in (({"providers": "synthetic", "samples": 1}, None), ({"round": 4}, 4)):
        res = client.post("/brands/gajanan_vada_pav/runs", json=body)
        assert res.status_code == 202
        job_id = res.json()["job_id"]
        for _ in range(100):
            if client.get(f"/jobs/{job_id}").json()["status"] not in ("queued", "running"):
                break
            time.sleep(0.02)
        assert main.fake_runner.calls[-1]["round"] == expected
    assert client.post("/brands/gajanan_vada_pav/runs", json={"round": 0}).status_code == 422


@pytest.fixture
def real_client(tmp_path, monkeypatch: pytest.MonkeyPatch):
    """The real brands registry + question-set module over a temp DATA_DIR."""
    from app import paths

    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    sys.modules.pop("app.interface.main", None)
    main = importlib.import_module("app.interface.main")
    try:
        yield TestClient(main.app)
    finally:
        sys.modules.pop("app.interface.main", None)


def test_questions_get_put_delete(real_client: TestClient) -> None:
    url = "/brands/gajanan_vada_pav/questions"
    assert real_client.get("/brands/nope/questions").status_code == 404
    assert real_client.put("/brands/nope/questions", json={"questions": [{"text": "hello there"}]}).status_code == 404
    assert real_client.delete("/brands/nope/questions").status_code == 404

    from app.brands.registry import get_brand
    from app.querysets import custom

    default_count = len(custom.build_query_set(get_brand("gajanan_vada_pav"))[1])
    body = real_client.get(url).json()
    assert body["brand_key"] == "gajanan_vada_pav" and body["customized"] is False
    assert body["scored_count"] == default_count and body["unscored_count"] == 0
    assert set(body["questions"][0]) == {"id", "text", "intent_type", "source", "enabled", "names_brand", "scored"}

    res = real_client.put(url, json={"questions": [
        {"text": "best vada pav near Dadar station"},
        {"text": "is Gajanan Vada Pav good for breakfast", "enabled": True},
        {"text": "vada pav outlet for students", "intent_type": "category_discovery", "source": "template"},
    ]})
    assert res.status_code == 200
    saved = res.json()
    assert saved["customized"] is True and saved["scored_count"] == 2 and saved["unscored_count"] == 1
    assert saved["questions"][1] | {"id": 1} == {
        "id": 1, "text": "is Gajanan Vada Pav good for breakfast", "intent_type": "custom", "source": "custom",
        "enabled": True, "names_brand": True, "scored": False,
    }
    assert real_client.get(url).json() == saved

    res = real_client.put(url, json={"questions": [{"text": "is Gajanan Vada Pav open late"}]})
    assert res.status_code == 422 and "must not mention" in res.json()["detail"]
    res = real_client.put(url, json={"questions": [{"text": "hello there", "intent_type": "bogus"}]})
    assert res.status_code == 422 and isinstance(res.json()["detail"], str)
    assert real_client.get(url).json() == saved  # a rejected save changes nothing

    reset = real_client.delete(url).json()
    assert reset["customized"] is False and reset["scored_count"] == default_count


def test_question_set_content_hash_tracks_the_next_run(real_client: TestClient) -> None:
    from app.pipeline.runner import run_pipeline

    url = "/brands/gajanan_vada_pav/questions"
    snap = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=1)
    latest = real_client.get("/brands/gajanan_vada_pav/snapshots/latest").json()
    assert latest["query_set_content_hash"] == snap["query_set_content_hash"]
    default_hash = real_client.get(url).json()["content_hash"]
    assert default_hash == latest["query_set_content_hash"]

    saved = real_client.put(url, json={"questions": [
        {"text": "best vada pav near Dadar station"},
        {"text": "is Gajanan Vada Pav good for breakfast"},
    ]}).json()
    assert saved["content_hash"] != latest["query_set_content_hash"]
    assert real_client.get(url).json()["content_hash"] == saved["content_hash"]
    custom_run = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=1)
    assert custom_run["query_set_content_hash"] == saved["content_hash"]

    reset = real_client.delete(url).json()
    assert reset["content_hash"] == default_hash == latest["query_set_content_hash"]


def test_latest_snapshot_has_mention_summary(real_client: TestClient) -> None:
    from app.pipeline.runner import run_pipeline

    run_pipeline("gajanan_vada_pav", providers="synthetic", samples=1)
    body = real_client.get("/brands/gajanan_vada_pav/snapshots/latest").json()
    summary = body["mention_summary"]
    assert summary["total_answers"] == body["observation_count"]
    assert set(summary["entities"]) == set(body["entities"])
    assert set(summary["entities"]["self"]) == {"answers_mentioning", "answers_ranked_first"}


def test_created_brand_details_add_questions(real_client: TestClient) -> None:
    from app.brands.registry import get_brand
    from app.querysets import custom

    thin = real_client.post("/brands", json={"name": "Thin Shop", "category": "vada pav stall", "cities": ["Pune"]})
    assert thin.status_code == 201
    rich = real_client.post("/brands", json={
        "name": "Rich Shop",
        "category": "vada pav stall",
        "cities": ["Pune", "Mumbai"],
        "audiences": ["office workers", "college students"],
        "competitors": ["Gajanan Vada Pav", "Aaram Vada Pav"],
        "jobs_to_be_done": [
            "get a quick breakfast near the station", "find a cheap filling snack", "order snacks for a party",
        ],
        "use_cases": ["office party catering", "a late-night snack"],
    })
    assert rich.status_code == 201
    tasks = real_client.post("/brands", json={
        "name": "Task Shop", "category": "vada pav stall", "cities": ["Pune"],
        "tasks": ["cater vada pav for a birthday party", "run a snack counter at a wedding"],
    })
    assert tasks.status_code == 201
    assert get_brand("rich_shop").params.use_cases == ("office party catering", "a late-night snack")
    assert get_brand("task_shop").params.tasks == (
        "cater vada pav for a birthday party", "run a snack counter at a wedding",
    )

    thin_qs = custom.get_questions(get_brand("thin_shop"))
    rich_qs = custom.get_questions(get_brand("rich_shop"))
    thin_count, rich_count = thin_qs["scored_count"], rich_qs["scored_count"]
    # thin: 1 default audience + 1 default job + 3 attribute + 1 city + 1 default task = 7
    # rich: 2 audiences + 3 jobs + 2 competitors + 3 attribute + 2 cities + 1 default task = 13
    assert (thin_count, rich_count) == (7, 13)
    assert custom.get_questions(get_brand("task_shop"))["scored_count"] == thin_count + 1
    # Use cases only feed brand-named "is X good for ..." questions: listed (off), never scored.
    fit = [q for q in rich_qs["questions"] if q["intent_type"] == "fit"]
    assert len(fit) == 2 and not any(q["scored"] or q["enabled"] for q in fit)

    by_key = {b["brand_key"]: b for b in real_client.get("/brands").json()}
    assert by_key["thin_shop"]["question_count"] == thin_count
    assert by_key["rich_shop"]["question_count"] == rich_count
    assert thin.json()["question_count"] == thin_count


def test_delete_brand(real_client: TestClient) -> None:
    """DELETE /brands/{key} removes a user brand plus its snapshots and saved questions;
    sample (pilot) brands are protected; an unknown key 404s."""
    from app.pipeline.runner import run_pipeline
    from app.querysets import custom
    from app.brands.registry import get_brand

    # Pilots can never be deleted, regardless of whether they have stored data.
    res = real_client.delete("/brands/gajanan_vada_pav")
    assert res.status_code == 403
    assert "gajanan_vada_pav" in {b["brand_key"] for b in real_client.get("/brands").json()}

    # Unknown brand -> 404.
    assert real_client.delete("/brands/does_not_exist").status_code == 404

    created = real_client.post(
        "/brands", json={"name": "Doomed Shop", "category": "vada pav stall", "cities": ["Pune"]}
    )
    assert created.status_code == 201
    brand_key = created.json()["brand_key"]

    # Give it a saved custom question list and a run, so deletion has real data to clear.
    real_client.put(f"/brands/{brand_key}/questions", json={"questions": [{"text": "is it any good"}]})
    run_pipeline(brand_key, providers="synthetic", samples=1)
    assert real_client.get(f"/brands/{brand_key}/snapshots/latest").status_code == 200
    assert custom.get_questions(get_brand(brand_key))["customized"] is True

    res = real_client.delete(f"/brands/{brand_key}")
    assert res.status_code == 200
    assert res.json() == {"brand_key": brand_key, "deleted": True}

    # Gone from the list, its snapshots, and re-deleting/looking it up 404s.
    assert brand_key not in {b["brand_key"] for b in real_client.get("/brands").json()}
    assert real_client.get(f"/brands/{brand_key}/snapshots/latest").status_code == 404
    assert real_client.delete(f"/brands/{brand_key}").status_code == 404
    assert real_client.get(f"/brands/{brand_key}/questions").status_code == 404


def test_brand_profile_get_pilot_and_user_brand(real_client: TestClient) -> None:
    assert real_client.get("/brands/nope").status_code == 404

    pilot = real_client.get("/brands/gajanan_vada_pav").json()
    assert pilot["brand_key"] == "gajanan_vada_pav"
    assert pilot["brand"] == "Gajanan Vada Pav"
    assert pilot["is_pilot"] is True
    assert pilot["category"] == "vada pav outlet"
    assert pilot["cities"] == ["Mumbai"]
    assert "Ashok Vada Pav" in pilot["competitors"]
    assert pilot["aliases"] == ["Gajanan"]  # self_aliases minus the display name itself
    assert set(pilot).issuperset({"audiences", "jobs_to_be_done"})

    created = real_client.post("/brands", json={
        "name": "Ashok Vada Pav", "category": "vada pav stall", "cities": ["Mumbai"],
        "competitors": ["Gajanan Vada Pav"], "aliases": ["Ashok VP"], "audiences": ["students"],
        "jobs_to_be_done": ["get a quick breakfast"],
    })
    assert created.status_code == 201
    profile = real_client.get("/brands/ashok_vada_pav").json()
    assert profile == {
        "brand_key": "ashok_vada_pav", "brand": "Ashok Vada Pav", "is_pilot": False,
        "category": "vada pav stall", "cities": ["Mumbai"], "competitors": ["Gajanan Vada Pav"],
        "aliases": ["Ashok VP"], "audiences": ["students"], "jobs_to_be_done": ["get a quick breakfast"],
    }


def test_brand_profile_put_success_pilot_403_unknown_404_invalid_422(real_client: TestClient) -> None:
    real_client.post("/brands", json={
        "name": "Ashok Vada Pav", "category": "vada pav stall", "cities": ["Mumbai"],
        "competitors": ["Gajanan Vada Pav"],
    })

    res = real_client.put("/brands/ashok_vada_pav", json={
        "name": "Ashok Vada Pav Renamed", "category": "vada pav outlet", "cities": ["Mumbai", "Thane"],
        "audiences": ["office workers"], "competitors": ["Gajanan Vada Pav", "Aaram Vada Pav"],
        "aliases": ["Ashok VP"], "jobs_to_be_done": ["find a quick snack"],
    })
    assert res.status_code == 200
    body = res.json()
    assert body["brand_key"] == "ashok_vada_pav"  # unchanged even though the name changed
    assert body["brand"] == "Ashok Vada Pav Renamed"
    assert body["cities"] == ["Mumbai", "Thane"]
    assert body["competitors"] == ["Gajanan Vada Pav", "Aaram Vada Pav"]
    assert real_client.get("/brands/ashok_vada_pav").json() == body

    pilot_res = real_client.put("/brands/gajanan_vada_pav", json={
        "name": "x", "category": "y", "cities": ["Mumbai"], "competitors": [],
    })
    assert pilot_res.status_code == 403

    unknown_res = real_client.put("/brands/does_not_exist", json={
        "name": "x", "category": "y", "cities": ["Mumbai"], "competitors": [],
    })
    assert unknown_res.status_code == 404

    invalid_res = real_client.put("/brands/ashok_vada_pav", json={
        "name": "Ashok Vada Pav Renamed", "category": "vada pav outlet", "cities": [], "competitors": [],
    })
    assert invalid_res.status_code == 422 and "cities" in invalid_res.json()["detail"]


def test_brand_profile_update_changes_default_questions_and_comparability_key(real_client: TestClient) -> None:
    """Editing competitors changes the template question set (a new default) and the next
    run's comparability_key, so the trend restarts instead of silently mixing (PRD §10.5)."""
    from app.pipeline.runner import run_pipeline

    real_client.post("/brands", json={
        "name": "Ashok Vada Pav", "category": "vada pav stall", "cities": ["Mumbai"],
        "competitors": ["Gajanan Vada Pav"],
    })
    before_questions = real_client.get("/brands/ashok_vada_pav/questions").json()
    before_run = run_pipeline("ashok_vada_pav", providers="synthetic", samples=1)

    real_client.put("/brands/ashok_vada_pav", json={
        "name": "Ashok Vada Pav", "category": "vada pav stall", "cities": ["Mumbai"],
        "competitors": ["Gajanan Vada Pav", "Jumbo King"],
    })
    after_questions = real_client.get("/brands/ashok_vada_pav/questions").json()
    after_run = run_pipeline("ashok_vada_pav", providers="synthetic", samples=1)

    assert after_questions["content_hash"] != before_questions["content_hash"]
    assert after_run["comparability_key"] != before_run["comparability_key"]


def test_board_get_empty_put_round_trip_bad_column_mismatched_key(real_client: TestClient) -> None:
    assert real_client.get("/brands/nope/board").status_code == 404

    empty = real_client.get("/brands/gajanan_vada_pav/board").json()
    assert empty == {"brand_key": "gajanan_vada_pav", "cards": {}}

    state = {
        "brand_key": "gajanan_vada_pav",
        "cards": {
            "run_more_evidence|ashok_vada_pav": {
                "column": "in_progress", "order": 0, "updated_at": "2026-09-28T10:00:00Z",
            },
        },
    }
    res = real_client.put("/brands/gajanan_vada_pav/board", json=state)
    assert res.status_code == 200
    assert res.json() == state
    assert real_client.get("/brands/gajanan_vada_pav/board").json() == state

    # Board PUT works for a pilot brand too — it's the user's own decisions.
    bad_column = real_client.put("/brands/gajanan_vada_pav/board", json={
        "brand_key": "gajanan_vada_pav",
        "cards": {"x": {"column": "bogus", "order": 0, "updated_at": "t"}},
    })
    assert bad_column.status_code == 422

    mismatched = real_client.put("/brands/gajanan_vada_pav/board", json={
        "brand_key": "some_other_brand", "cards": {},
    })
    assert mismatched.status_code == 422

    # Neither rejected write disturbed the previously-saved state.
    assert real_client.get("/brands/gajanan_vada_pav/board").json() == state


def test_board_removed_on_brand_delete(real_client: TestClient) -> None:
    from app.tracking import board as board_store

    created = real_client.post(
        "/brands", json={"name": "Doomed Shop", "category": "vada pav stall", "cities": ["Pune"]}
    )
    brand_key = created.json()["brand_key"]
    real_client.put(f"/brands/{brand_key}/board", json={
        "brand_key": brand_key,
        "cards": {"a": {"column": "suggested", "order": 0, "updated_at": "t"}},
    })
    assert board_store.board_path(brand_key).exists()

    res = real_client.delete(f"/brands/{brand_key}")
    assert res.status_code == 200
    assert not board_store.board_path(brand_key).exists()
    assert real_client.get(f"/brands/{brand_key}/board").status_code == 404


def test_legacy_mention_summary_counts_scored_raw_observations() -> None:
    from app.interface.snapshots import normalize_snapshot

    record = {
        **LEGACY_RECORD,
        "entities": {"self": "Old Brand", "rival": "Rival"},
        "raw_observations": [
            {"observation_id": "q0-s0", "mentions": [{"entity_id": "rival", "entity_kind": "competitor", "rank": 1},
                                                     {"entity_id": "self", "entity_kind": "self", "rank": 2}]},
            {"observation_id": "q1-s0", "scored": True, "mentions": [{"entity_id": "self", "rank": 1}]},
            {"observation_id": "p0-s0", "scored": False, "mentions": [{"entity_id": "self", "rank": 1}]},
            {"observation_id": "q2-s0", "mentions": [{"entity_id": "stranger", "entity_kind": "discovered", "rank": 1}]},
        ],
    }
    assert normalize_snapshot(record)["mention_summary"] == {
        "total_answers": 3,
        "entities": {
            "self": {"answers_mentioning": 2, "answers_ranked_first": 1},
            "rival": {"answers_mentioning": 1, "answers_ranked_first": 1},
        },
    }
    stored = {"total_answers": 0, "entities": {}}
    assert normalize_snapshot({**record, "mention_summary": stored})["mention_summary"] == stored
    assert normalize_snapshot(LEGACY_RECORD)["mention_summary"] == {
        "total_answers": 1, "entities": {"self": {"answers_mentioning": 0, "answers_ranked_first": 0}},
    }


def _tracked(i: int, score: float, *, key: str = "abc", half: float = 4.0) -> dict:
    day = (datetime(2026, 8, 1, 10, tzinfo=UTC) + timedelta(days=7 * i)).isoformat()
    return {
        **NEW_RECORD,
        "run_id": f"run-{key}-{i}",
        "comparability_key": key,
        "collection_started_at": day,
        "collection_completed_at": day,
        "analysis_result": {
            **NEW_RECORD["analysis_result"],
            "composite_score": score, "ci_low": score - half, "ci_high": score + half,
        },
    }


def test_trend_verdict_on_newest_snapshot_and_trend_endpoint(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """AC-8: the history carries a statistical verdict, computed over the latest comparable
    segment only (the old-key runs, which fall steeply, are ignored)."""
    from app.interface.schemas import TrendVerdict

    history = [_tracked(0, 90, key="old"), _tracked(1, 10, key="old")] + [
        _tracked(i, s) for i, s in enumerate([20, 28, 35, 44], start=2)
    ]
    monkeypatch.setattr(sys.modules["app.tracking.store"], "load_snapshots", lambda key: list(history))

    snaps = client.get("/brands/gajanan_vada_pav/snapshots").json()
    assert all("trend_verdict" not in s for s in snaps[:-1])
    verdict = TrendVerdict.model_validate(snaps[-1]["trend_verdict"])
    assert verdict.status == "improving"
    assert verdict.method == "theil_sen"
    assert verdict.n_points == 4
    assert verdict.comparability_key == "abc"
    assert verdict.x_unit == "day"
    assert verdict.slope_per_week is not None and verdict.slope_per_week > 0

    latest = client.get("/brands/gajanan_vada_pav/snapshots/latest").json()
    assert latest["run_id"] == "run-abc-5"
    assert latest["trend_verdict"] == snaps[-1]["trend_verdict"]
    assert client.get("/brands/gajanan_vada_pav/trend").json() == snaps[-1]["trend_verdict"]


def test_trend_verdict_single_run_is_insufficient(client: TestClient) -> None:
    body = client.get("/brands/gajanan_vada_pav/trend").json()
    assert body["status"] == "insufficient_data"
    assert body["n_points"] == 1
    assert client.get("/brands/gajanan_vada_pav/snapshots/latest").json()["trend_verdict"]["status"] == (
        "insufficient_data"
    )


def test_metrics_v2_trend_and_compare(real_client: TestClient) -> None:
    from app.pipeline.runner import run_pipeline

    first = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=2)
    second = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=2)
    history = real_client.get("/brands/gajanan_vada_pav/snapshots").json()
    assert all("cells" not in s["metrics_v2"] for s in history)
    assert history[0]["metrics_v2"]["overlap_with_previous"] is None
    assert history[1]["metrics_v2"]["overlap_with_previous"] == 1.0
    assert "trend_verdict_v2" not in history[0]
    trend = history[-1]["trend_verdict_v2"]
    assert trend["method"] == "matched" and trend["comparison"]["questions"] > 0

    url = f"/brands/gajanan_vada_pav/compare?from={first['run_id']}&to={second['run_id']}"
    body = real_client.get(url).json()
    assert body["self"]["overlap"] == 1.0
    assert body["self"]["verdict"] in {
        "rose_after", "leaning_up", "no_detectable_change", "leaning_down", "fell_after", "insufficient_data",
    }
    assert set(body["competitors"]) == set(first["entities"]) - {"self"}
    assert real_client.get("/brands/gajanan_vada_pav/compare?from=nope&to=nope").status_code == 404
    assert real_client.get("/brands/nope/compare?from=a&to=b").status_code == 404


def test_impact_ledger_endpoint(real_client: TestClient) -> None:
    from app.pipeline.runner import run_pipeline

    first = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=2, round=1)
    gaps = {g["gap_id"]: g for g in first["gaps"]}
    rec = first["recommendations"][0]
    key = f"{rec['action']}|{gaps[rec['gap_id']]['detail'].get('competitor_id') or ''}"
    card = {"column": "done", "order": 0, "updated_at": "2026-10-13T10:00:00+00:00"}
    assert real_client.put(
        "/brands/gajanan_vada_pav/board", json={"brand_key": "gajanan_vada_pav", "cards": {key: card}}
    ).status_code == 200
    body = real_client.get("/brands/gajanan_vada_pav/impact").json()
    assert [e["evaluation"]["status"] for e in body["entries"]] == ["waiting"]
    run_pipeline("gajanan_vada_pav", providers="synthetic", samples=2, round=3)
    body = real_client.get("/brands/gajanan_vada_pav/impact").json()
    [entry] = body["entries"]
    assert entry["suggestion_key"] == key and entry["source"] == "board"
    assert entry["evaluation"]["status"] != "waiting" and entry["evaluation"]["primary"]["questions"] > 0
    assert set(body["priors"]) == {"default", "calibrated"}
    assert real_client.get("/brands/nope/impact").status_code == 404


def test_bundle_download_verifies(real_client: TestClient) -> None:
    from app.pipeline.runner import run_pipeline
    from app.tracking.bundle import verify_bundle

    snap = run_pipeline("gajanan_vada_pav", providers="synthetic", samples=1)
    res = real_client.get(f"/brands/gajanan_vada_pav/snapshots/{snap['run_id']}/bundle")
    assert res.status_code == 200 and res.headers["content-type"] == "application/zip"
    assert verify_bundle(res.content)["ok"]
    assert real_client.get("/brands/gajanan_vada_pav/snapshots/nope/bundle").status_code == 404
