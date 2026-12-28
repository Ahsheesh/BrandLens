"""The same behaviour with PostgreSQL as with files, and an importer that loses nothing."""

import json
import threading
import time
from datetime import UTC, datetime

import pytest
from sqlalchemy import text

from app import db, paths
from app.brands import facts, registry, rivals
from app.collection import trace
from app.db import tables
from app.db.importer import import_files
from app.interface.jobs import JobManager
from app.orchestration import schedules
from app.pipeline.runner import finish_interrupted_run, run_pipeline
from app.querysets import custom
from app.tracking import board, impact_ledger, journal, rescore, store
from app.tracking.bundle import build_bundle, verify_bundle
from tests.unit.db.conftest import URL

BRAND = "gajanan_vada_pav"
SPEC = {"name": "Café Müller", "category": "cafe", "cities": ["Pune"], "competitors": ["Other Cafe"], "aliases": ["मुलर"]}


def _verify(brand_key, run_id):
    record = store.get_snapshot(brand_key, run_id)
    result = verify_bundle(build_bundle(record, record.pop("raw_observations")))
    assert result["ok"], result["checks"]
    return [(c["check"], c["status"]) for c in result["checks"]]


def _files_then_import(tmp_path):
    """Make a file history (as before the upgrade), then switch to the database and import it."""
    db.configure(None)
    runs = [run_pipeline(BRAND, providers="synthetic", samples=2, round=r) for r in (1, 2)]
    registry.create_brand(SPEC)
    before = store.load_snapshots(BRAND, include_raw=True)
    checks = [_verify(BRAND, r["run_id"]) for r in runs]
    db.configure(URL)
    return runs, before, checks


def test_imported_runs_are_identical_and_still_verify(pg):
    runs, before, checks = _files_then_import(pg)
    assert store.load_snapshots(BRAND) == []
    report = import_files()
    assert report.problems == [] and report.copied["runs"] == 2 and report.copied["brands"] == 1
    after = store.load_snapshots(BRAND, include_raw=True)
    assert json.dumps(after, ensure_ascii=False) == json.dumps(before, ensure_ascii=False)  # key order and digits too
    assert [_verify(BRAND, r["run_id"]) for r in runs] == checks
    assert registry.get_brand("cafe_muller").self_aliases == ("Café Müller", "मुलर")


def test_importing_again_adds_nothing_and_does_not_undo_changes(pg):
    _files_then_import(pg)
    import_files()
    registry.update_brand("cafe_muller", {**SPEC, "cities": ["Nashik"]})
    store_files = (pg / "brands.json").read_text(encoding="utf-8")
    again = import_files()
    assert not again.copied and again.already["runs"] == 2
    assert registry.get_brand("cafe_muller").params.cities == ("Nashik",)
    registry.delete_brand("cafe_muller")
    (pg / "brands.json").write_text(store_files, encoding="utf-8")
    import_files()
    with pytest.raises(KeyError):
        registry.get_brand("cafe_muller")
    assert len(store.load_snapshots(BRAND)) == 2


def test_old_inline_history_imports_once_whether_or_not_it_was_split_first(pg):
    legacy = {"brand_key": "old", "brand": "Old", "collected_at": "2026-09-02T15:00:00+00:00",
              "analysis_result": {"composite_score": 1.0},
              "raw_observations": [{"observation_id": "q0-s0", "query_text": "q", "response_text": "a\u0000b", "mentions": []}]}
    path = pg / "tracking" / "old.jsonl"
    path.parent.mkdir()
    path.write_text(json.dumps(legacy) + "\n{broken\n", encoding="utf-8")
    report = import_files()
    assert report.copied["runs"] == 1 and report.problems == ["old.jsonl line 2: damaged, not copied (the file is unchanged)"]
    [snap] = store.load_snapshots("old", include_raw=True)
    assert snap["raw_observations"] == legacy["raw_observations"] and snap["legacy_record"] is True

    import importlib.util
    from pathlib import Path

    script = Path(__file__).resolve().parents[3] / "scripts" / "migrate_split_observations.py"
    spec = importlib.util.spec_from_file_location("migrate_split", script)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.migrate(pg)[0]["split"] == 1
    assert not import_files().copied


def test_a_damaged_brands_file_is_reported_and_picked_up_once_repaired(pg):
    (pg / "brands.json").write_text('[{"brand_key": "x"', encoding="utf-8")
    report = import_files()
    assert len(report.problems) == 1 and "brands.json" in report.problems[0]
    db.configure(None)
    (pg / "brands.json").unlink()
    registry.create_brand(SPEC)
    db.configure(URL)
    assert import_files().copied["brands"] == 1


def test_questions_board_facts_and_rivals_are_imported_and_kept(pg):
    brand = registry.get_brand(BRAND)

    def state():
        return (custom.get_questions(registry.get_brand(BRAND)), board.load_board(BRAND), facts.load(BRAND),
                rivals.load(BRAND), registry.get_brand(BRAND).alias_table())

    db.configure(None)
    custom.save_questions(brand, [{"text": "best vada pav near Dadar", "intent_type": "custom", "source": "custom", "enabled": True}])
    board.save_board(BRAND, {"card": {"column": "todo", "order": 0}})
    facts.save(BRAND, {"areas": ["Thane"], "prices": [{"item": "वडा पाव", "min": 20}]})
    registry.track_rival(BRAND, "Kunjvihar")
    before = state()
    (pg / "facts" / "va_mayekar_opticians.json").write_text("{oops")

    db.configure(URL)
    assert state() != before
    report = import_files()
    assert state() == before
    assert len(report.problems) == 1 and "va_mayekar_opticians.json" in report.problems[0]

    facts.save(BRAND, {"areas": ["Dadar"]})
    custom.reset_questions(brand)
    import_files()  # neither the edit nor the reset is undone
    assert facts.load(BRAND)["areas"] == ["Dadar"] and not custom.get_questions(brand)["customized"]
    store.delete_brand_data(BRAND)
    assert facts.load(BRAND) == facts.empty() and board.load_board(BRAND)["cards"] == {}


def test_dry_run_changes_nothing(pg):
    _files_then_import(pg)
    assert import_files(dry_run=True).copied["runs"] == 2
    assert store.load_snapshots(BRAND) == [] and import_files().copied["runs"] == 2


def test_pipeline_history_and_metrics_live_in_the_database(pg):
    snap = run_pipeline(BRAND, providers="synthetic", samples=2)
    assert not (pg / "tracking").exists() and journal.unfinished() == []
    assert store.brand_keys_with_data() == {BRAND}
    light = store.load_snapshots(BRAND)[-1]
    assert "raw_observations" not in light and light["gaps"] == json.loads(json.dumps(snap["gaps"]))
    assert store.load_observations(BRAND, snap["run_id"]) == snap["raw_observations"]
    assert store.load_observations(BRAND, "nope") is None
    _verify(BRAND, snap["run_id"])

    fingerprint = store.history_fingerprint(BRAND)
    old = {**light, "metrics_v2": None}
    first = rescore.metrics_for(BRAND, old)
    other = {**first, "metric_config_hash": "another-version", "vi": -1}
    store.save_metrics(BRAND, snap["run_id"], other)
    assert rescore.metrics_for(BRAND, old) == first  # versions sit side by side
    assert store.load_metrics(BRAND, snap["run_id"], "another-version", first["alias_signature"]) == other
    assert store.history_fingerprint(BRAND) == fingerprint


def test_deleting_a_brand_removes_its_rows_but_keeps_request_counts(pg):
    registry.create_brand(SPEC)
    run_pipeline("cafe_muller", providers="synthetic", samples=1)
    impact_ledger._append("cafe_muller", {"type": "experiment_planned", "x": 1})
    schedules.save_schedule(schedules.build_schedule("cafe_muller", cadence="daily", hour=9, providers="synthetic"))
    trace.record(trace.CallContext(trace.RUN, "cafe_muller", "r1"), "groq", model="m", latency_ms=5)
    assert impact_ledger.load_events("cafe_muller") == [{"type": "experiment_planned", "x": 1}]
    registry.delete_brand("cafe_muller")
    assert store.load_snapshots("cafe_muller") == [] and schedules.list_schedules() == []
    assert impact_ledger.load_events("cafe_muller") == []
    [call] = trace.load()
    assert call["brand_key"] is None and call["provider_id"] == "groq"
    with db.begin() as c:
        assert c.execute(text("SELECT count(*) FROM observations")).scalar_one() == 0


def test_two_brands_created_at_once_are_both_kept_and_duplicates_refused(pg):
    errors = []

    def create(name):
        try:
            registry.create_brand({**SPEC, "name": name})
        except ValueError as exc:
            errors.append(exc)

    threads = [threading.Thread(target=create, args=(n,)) for n in ("One", "Two", "Three", "Three")]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert {b.name for b in registry.list_brands() if not b.is_pilot} == {"One", "Two", "Three"} and len(errors) == 1


def test_a_queued_job_is_taken_by_one_process_only(pg):
    ran = []

    def run(brand_key, **_):
        ran.append(brand_key)
        return {"run_id": "r", "status": "completed"}

    params = {"providers": "synthetic", "samples": 1, "round": None}
    from app.db import tables

    tables.save_job({"job_id": "j", "brand_key": BRAND, "kind": "analysis", "status": "queued", "message": "", "done": 0,
                     "total": 0, "providers": [], "created_at": datetime.now(UTC).timestamp(), "params": params})
    managers = [JobManager(lambda: run) for _ in range(2)]  # the old and new server during a deploy
    [m.recover_from_restart() for m in managers]
    assert [m.resume_queued() for m in managers] == [1, 1]
    [m._queues["analysis"].join() for m in managers]
    assert ran == [BRAND]
    assert sorted(m.get("j")["status"] for m in managers) == ["completed", "interrupted"]
    assert tables.jobs()[0]["status"] == "completed"


def test_one_due_time_is_handled_once(pg):
    record = schedules.build_schedule(BRAND, cadence="daily", hour=9, providers="synthetic", now=datetime(2026, 1, 1, tzinfo=UTC))
    schedules.save_schedule(record)
    moved = schedules.advance(record, datetime(2026, 1, 5, tzinfo=UTC))
    assert schedules.replace_if_due(moved, record["next_run_at"]) is True
    assert schedules.replace_if_due(moved, record["next_run_at"]) is False
    assert schedules.get_schedule(BRAND) == moved


def test_a_crashed_run_is_finished_from_the_database(pg, monkeypatch):
    from app.pipeline import runner

    facts.save(BRAND, {"areas": ["Thane"], "prices": [{"item": "vada pav", "min": 1}]})
    monkeypatch.setattr(runner, "score", lambda *a, **k: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        run_pipeline(BRAND, providers="synthetic", samples=1)
    monkeypatch.undo()
    monkeypatch.setattr(paths, "DATA_DIR", pg)
    facts.save(BRAND, {"areas": ["Pune"]})  # edited since: the run keeps the facts it asked about
    [left] = journal.unfinished()
    snap = finish_interrupted_run(BRAND, left.run_id)
    assert snap["run_id"] == left.run_id and store.load_snapshots(BRAND)[-1]["run_id"] == left.run_id
    assert snap["confirmed_facts"]["areas"] == ["Thane"]
    assert journal.unfinished() == []
    _verify(BRAND, left.run_id)


def test_url_forms_and_password_safety():
    assert db.normalize_url("postgres://u:p@h/d") == "postgresql+psycopg://u:p@h/d"
    assert db.normalize_url(" ") is None
    with pytest.raises(ValueError) as err:
        db.normalize_url("mysql://u:secret@h/d")
    assert "secret" not in str(err.value)


def test_source_checks_read_back_the_same_from_files_and_from_the_database(pg):
    from app.pipeline.source_check import run_source_check
    from app.tracking.check_store import source_store
    from tests.unit.db.conftest import URL

    db.configure(None)
    first = run_source_check(BRAND)
    in_files = source_store.load_all(BRAND), source_store.load_answers(BRAND, first["check_id"])
    db.configure(URL)
    assert import_files().copied["source checks"] == 1
    assert import_files().copied["source checks"] == 0
    assert (source_store.load_all(BRAND), source_store.load_answers(BRAND, first["check_id"])) == in_files

    second = run_source_check(BRAND)
    assert [c["check_id"] for c in source_store.load_all(BRAND)] == [first["check_id"], second["check_id"]]
    assert source_store.load_answers(BRAND, "src-none") is None
    store.delete_brand_data(BRAND)
    assert source_store.load_all(BRAND) == []


def test_language_and_website_checks_read_back_the_same_from_files_and_from_the_database(pg):
    from app.pipeline.language_check import run_language_check
    from app.pipeline.website_check import run_website_check
    from app.tracking.check_store import language_store, website_store
    from tests.unit.db.conftest import URL

    db.configure(None)
    check = run_language_check(BRAND)
    run_website_check(BRAND)

    def everything():
        return language_store.load_all(BRAND), language_store.load_answers(BRAND, check["check_id"]), website_store.load_all(BRAND)

    in_files = everything()
    db.configure(URL)
    copied = import_files().copied
    assert (copied["language checks"], copied["website checks"]) == (1, 1)
    assert everything() == in_files
    store.delete_brand_data(BRAND)
    assert everything() == ([], None, [])


def test_an_experiment_lives_in_the_database(pg):
    from app.pipeline.runner import run_pipeline
    from app.tracking import experiments
    from app.tracking.brief import weekly_brief

    brand = "gajanan_vada_pav"
    snap = run_pipeline(brand, providers="synthetic", samples=2)
    e = experiments.lock(
        brand, surface="answers", recommendation_id=snap["recommendations"][0]["recommendation_id"],
        baseline_checks=1, followup_checks=1, wait_days=0,
    )
    run_pipeline(brand, providers="synthetic", samples=2)
    experiments.record_fix(brand, e["experiment_id"])
    run_pipeline(brand, providers="synthetic", samples=2)
    decided = experiments.get(brand, e["experiment_id"])
    assert decided["state"]["phase"] == "decided"
    # Read back exactly as decided.
    assert experiments.get(brand, e["experiment_id"])["state"]["result"] == decided["state"]["result"]
    assert weekly_brief(brand, [])["changed"]


def test_deleting_a_business_forgets_its_jobs(pg):
    manager = JobManager(lambda: None)
    job = manager.submit_task("some_shop", kind="website_check", fn=lambda progress: {})
    for _ in range(200):
        if not manager.busy("some_shop"):
            break
        time.sleep(0.02)
    manager.forget("some_shop")
    assert manager.get(job["job_id"]) is None and tables.jobs() == []
    assert db.works()
