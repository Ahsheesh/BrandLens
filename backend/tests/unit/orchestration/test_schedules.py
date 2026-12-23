"""Schedules (AC-8): due times, what a due schedule does, and finishing crashed runs."""

import json
from datetime import UTC, datetime, timedelta

import pytest

from app import paths
from app.orchestration import schedules
from app.orchestration.cadence import next_run
from app.orchestration.scheduler import ABANDONED_AFTER, Scheduler
from app.pipeline import runner
from app.tracking import journal, store
from app.tracking.bundle import build_bundle, verify_bundle

BRAND = "gajanan_vada_pav"
NOW = datetime(2026, 12, 22, 16, 0, tzinfo=UTC)  # Tuesday, 21:30 in India


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    return tmp_path


class _Jobs:
    def __init__(self, active=()):
        self.submitted, self.active = [], list(active)

    def submit(self, brand_key, **kwargs):
        self.submitted.append((brand_key, kwargs))
        return {"job_id": f"job-{len(self.submitted)}"}

    def list(self, brand_key=None):
        return self.active


def _save(**kwargs):
    record = schedules.build_schedule(BRAND, **{"cadence": "daily", "hour": 9, "providers": "synthetic", "now": NOW, **kwargs})
    schedules.save_schedule(record)
    return record


def _scheduler(jobs, known=True):
    return Scheduler(jobs, runner.finish_interrupted_run, lambda _k: known)


# --- due times


def test_due_times_are_wall_clock_times_in_the_schedule_time_zone():
    india = {"hour": 9, "weekday": 0, "timezone": "Asia/Kolkata"}
    assert next_run("daily", after=NOW, **india) == datetime(2026, 12, 23, 3, 30, tzinfo=UTC)
    assert next_run("weekly", after=NOW, **india) == datetime(2026, 12, 28, 3, 30, tzinfo=UTC)
    due = datetime(2026, 12, 28, 3, 30, tzinfo=UTC)
    assert next_run("weekly", after=due, **india) == due + timedelta(days=7)  # strictly after
    assert next_run("weekly", after=due - timedelta(seconds=1), **india) == due
    # Already Wednesday in India while still Tuesday in UTC.
    late = datetime(2026, 12, 22, 19, 0, tzinfo=UTC)
    assert next_run("weekly", after=late, hour=0, weekday=2, timezone="Asia/Kolkata") == datetime(2026, 12, 29, 18, 30, tzinfo=UTC)


def test_due_times_across_clock_changes():
    berlin = {"weekday": 0, "timezone": "Europe/Berlin"}
    before = datetime(2026, 3, 28, 12, 0, tzinfo=UTC)  # clocks go forward on 29 March: 02:00 -> 03:00
    first = next_run("daily", after=before, hour=9, **berlin)
    assert first == datetime(2026, 3, 29, 7, 0, tzinfo=UTC)
    assert next_run("daily", after=before - timedelta(days=1), hour=9, **berlin) == datetime(2026, 3, 28, 8, 0, tzinfo=UTC)
    assert next_run("daily", after=before, hour=2, **berlin) == datetime(2026, 3, 29, 1, 0, tzinfo=UTC)  # runs at 03:00
    october = datetime(2026, 10, 24, 12, 0, tzinfo=UTC)  # 02:00 happens twice on 25 October
    twice = next_run("daily", after=october, hour=2, **berlin)
    assert twice == datetime(2026, 10, 25, 0, 0, tzinfo=UTC)
    assert next_run("daily", after=twice, hour=2, **berlin) == datetime(2026, 10, 26, 1, 0, tzinfo=UTC)


@pytest.mark.parametrize("bad", [{"cadence": "hourly"}, {"hour": 24}, {"weekday": 7}, {"samples": 0}, {"timezone": "Mars/Base"},
                                 {"timezone": "../etc"}, {"providers": "nope"}])
def test_invalid_schedules_are_refused(bad):
    with pytest.raises(ValueError):
        schedules.build_schedule(BRAND, **{"cadence": "daily", "hour": 9, "providers": "synthetic", **bad})


# --- which AIs


@pytest.fixture
def keys(monkeypatch):
    from app.collection import registry

    configured: set[str] = set()
    monkeypatch.setattr(registry, "_configured", lambda pid, _s: pid in configured or pid in ("synthetic", "replay"))
    return configured


def test_anthropic_is_never_scheduled(keys):
    keys |= {"gemini", "anthropic"}
    assert schedules.scheduled_provider_ids("auto") == ["gemini"]
    with pytest.raises(ValueError, match="Anthropic"):
        schedules.scheduled_provider_ids("gemini,anthropic")
    keys.discard("gemini")
    with pytest.raises(ValueError, match="Anthropic"):  # and no silent switch to practice data
        schedules.scheduled_provider_ids("auto")


def test_a_schedule_can_be_turned_off_after_its_ai_is_gone(keys):
    keys.add("gemini")
    on = schedules.build_schedule(BRAND, cadence="daily", hour=9, providers="gemini", now=NOW)
    keys.discard("gemini")
    with pytest.raises(ValueError):
        schedules.build_schedule(BRAND, cadence="daily", hour=9, providers="gemini", now=NOW, previous=on)
    off = schedules.build_schedule(BRAND, cadence="daily", hour=9, providers="gemini", enabled=False, now=NOW, previous=on)
    assert (off["enabled"], off["next_run_at"], off["live"]) == (False, None, True)


@pytest.mark.parametrize("before,after", [({"gemini"}, set()), (set(), {"gemini"})])
def test_a_schedule_never_switches_between_real_and_practice_data(keys, before, after):
    keys |= before
    record = _save(providers="auto")
    keys.clear()
    keys |= after
    jobs = _Jobs()
    _scheduler(jobs).tick(datetime.fromisoformat(record["next_run_at"]))
    assert jobs.submitted == [] and schedules.get_schedule(BRAND)["last_outcome"] == "skipped_providers"


# --- starting due runs


def test_a_due_schedule_starts_one_run_and_moves_on():
    record = _save(samples=2)
    jobs = _Jobs()
    scheduler = _scheduler(jobs)
    due = datetime.fromisoformat(record["next_run_at"])
    scheduler.tick(due - timedelta(seconds=1))
    assert jobs.submitted == []
    scheduler.tick(due)
    scheduler.tick(due + timedelta(seconds=30))
    assert jobs.submitted == [(BRAND, {"providers": "synthetic", "samples": 2, "live": False, "trigger": "schedule"})]
    now = schedules.get_schedule(BRAND)
    assert now["last_outcome"] == "started" and now["last_job_id"] == "job-1"
    assert now["last_due_at"] == record["next_run_at"]
    assert datetime.fromisoformat(now["next_run_at"]) == due + timedelta(days=1)


def test_a_server_that_was_off_for_days_catches_up_with_one_run():
    record = _save()
    jobs = _Jobs()
    back = datetime.fromisoformat(record["next_run_at"]) + timedelta(days=5, hours=2)
    _scheduler(jobs).tick(back)
    assert len(jobs.submitted) == 1
    assert back < datetime.fromisoformat(schedules.get_schedule(BRAND)["next_run_at"]) <= back + timedelta(days=1)


def test_a_due_schedule_does_not_pile_up_behind_an_unfinished_run():
    record = _save()
    jobs = _Jobs(active=[{"status": "running", "kind": "analysis"}])
    _scheduler(jobs).tick(datetime.fromisoformat(record["next_run_at"]))
    assert jobs.submitted == [] and schedules.get_schedule(BRAND)["last_outcome"] == "skipped_busy"


def test_disabled_schedules_and_deleted_brands_start_nothing():
    _save(enabled=False)
    jobs = _Jobs()
    _scheduler(jobs).tick(NOW + timedelta(days=30))
    assert jobs.submitted == [] and schedules.get_schedule(BRAND)["next_run_at"] is None
    _save()
    _scheduler(jobs, known=False).tick(NOW + timedelta(days=30))
    assert jobs.submitted == [] and schedules.get_schedule(BRAND) is None


def test_a_damaged_schedules_file_is_not_overwritten(data_dir):
    _save()
    path = data_dir / "schedules.json"
    path.write_text(path.read_text()[:-5])
    damaged = path.read_bytes()
    with pytest.raises(paths.DamagedFileError):
        _save()
    _scheduler(_Jobs()).tick(NOW + timedelta(days=30))  # does not raise either
    assert path.read_bytes() == damaged


# --- interrupted runs


def _crash_during_collection(monkeypatch, after: int) -> None:
    """Run until `after` answers are in, then die the way a killed process does."""

    class Killed(BaseException):
        pass

    count = {"n": 0}
    real = journal.write

    def write(brand_key, run_id, entry):
        real(brand_key, run_id, entry)
        count["n"] += "answer" in entry
        if count["n"] >= after:
            raise Killed

    monkeypatch.setattr(journal, "write", write)
    with pytest.raises(Killed):
        runner.run_pipeline(BRAND, providers="synthetic", samples=3)
    monkeypatch.setattr(journal, "write", real)


def test_answers_collected_before_a_crash_are_scored_later(monkeypatch):
    _crash_during_collection(monkeypatch, after=50)
    assert store.load_snapshots(BRAND) == []
    [left] = journal.unfinished()
    scheduler = _scheduler(_Jobs())
    scheduler.tick(left.last_write + ABANDONED_AFTER - timedelta(seconds=5))
    assert store.load_snapshots(BRAND) == []  # could still be a slow live run
    scheduler.tick(left.last_write + ABANDONED_AFTER)
    [snap] = store.load_snapshots(BRAND)
    assert snap["run_id"] == left.run_id and snap["observation_count"] == 50
    assert snap["status"] == "partial" and snap["admission"]["sample_completeness"] < 1
    assert snap["provider_usage"]["synthetic"]["skip_reason"] == "interrupted"
    assert journal.unfinished() == []
    full = store.get_snapshot(BRAND, left.run_id)
    result = verify_bundle(build_bundle(full, full.pop("raw_observations")))
    assert result["ok"], result["checks"]
    scheduler.tick(left.last_write + timedelta(days=1))
    assert len(store.load_snapshots(BRAND)) == 1


def test_a_recovered_run_scores_the_same_as_one_that_did_not_crash(data_dir, monkeypatch):
    whole = runner.run_pipeline(BRAND, providers="synthetic", samples=2, round=1)
    real = runner.score
    monkeypatch.setattr(runner, "score", lambda *a, **k: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        runner.run_pipeline(BRAND, providers="synthetic", samples=2, round=1)
    monkeypatch.setattr(runner, "score", real)
    [left] = journal.unfinished()
    recovered = runner.finish_interrupted_run(BRAND, left.run_id)
    assert recovered["status"] == whole["status"] == "completed"
    assert recovered["raw_observations"] == whole["raw_observations"]
    assert recovered["analysis_result"] == whole["analysis_result"]


def test_a_run_that_cannot_be_scored_keeps_its_answers_and_is_not_retried_in_a_loop(monkeypatch):
    _crash_during_collection(monkeypatch, after=30)
    calls = []

    def broken(brand_key, run_id):
        calls.append(run_id)
        raise RuntimeError

    scheduler = Scheduler(_Jobs(), broken, lambda _k: True)
    later = datetime.now(UTC) + timedelta(hours=1)
    scheduler.tick(later)
    scheduler.tick(later)
    assert len(calls) == 1 and len(journal.unfinished()) == 1


def test_a_half_written_last_answer_is_ignored(data_dir, monkeypatch):
    _crash_during_collection(monkeypatch, after=30)
    [left] = journal.unfinished()
    path = data_dir / "collecting" / BRAND / f"{left.run_id}.jsonl"
    with path.open("a", encoding="utf-8") as f:
        f.write('{"at": "2026-12-22T16:00:00+00:00", "answer": {"observ')
    _plan, answers, _last = journal.read(BRAND, left.run_id)
    assert len(answers) == 30


def test_cancelling_discards_the_answers():
    class Cancel(Exception):
        discard_answers = True

    def on_progress(_message, done, _total):
        if done == 5:
            raise Cancel

    with pytest.raises(Cancel):
        runner.run_pipeline(BRAND, providers="synthetic", samples=1, on_progress=on_progress)
    assert journal.unfinished() == []


def test_schedules_file_is_plain_json(data_dir):
    record = _save()
    assert json.loads((data_dir / "schedules.json").read_text()) == [record]


# --- daily limits


def _plan(brand_key, limits, monkeypatch, **kwargs):
    from app.brands.registry import get_brand
    from app.orchestration import quota

    monkeypatch.setenv("DAILY_REQUEST_LIMITS", limits)
    record = schedules.build_schedule(brand_key, **{"cadence": "daily", "hour": 9, "providers": "groq", "now": NOW, **kwargs})
    return record, quota.over_daily_limit(record, get_brand(brand_key))


def test_schedules_together_never_plan_past_a_daily_limit(keys, monkeypatch):
    from app.brands.registry import get_brand
    from app.orchestration.quota import requests_per_provider

    keys |= {"groq"}
    other = "va_mayekar_opticians"
    one, two = (requests_per_provider(get_brand(b), 1) for b in (BRAND, other))
    record, problem = _plan(BRAND, f"groq={one}", monkeypatch, samples=1)
    assert problem is None
    assert "groq" in _plan(BRAND, f"groq={one}", monkeypatch, samples=2)[1]
    assert _plan(BRAND, "groq=none", monkeypatch, samples=10)[1] is None

    schedules.save_schedule({**record, "cadence": "weekly", "weekday": 2})
    both = one + two
    tight = f"groq={both - 1}"
    assert _plan(other, tight, monkeypatch, samples=1)[1] is not None  # a daily run meets it on Wednesdays
    assert _plan(other, tight, monkeypatch, samples=1, cadence="weekly", weekday=2)[1] is not None
    assert _plan(other, tight, monkeypatch, samples=1, cadence="weekly", weekday=3)[1] is None
    assert _plan(other, f"groq={both}", monkeypatch, samples=1)[1] is None


def test_truth_check_questions_count_towards_the_limit(keys, monkeypatch):
    from app.brands import facts
    from app.brands.registry import get_brand
    from app.orchestration.quota import requests_per_provider

    keys |= {"groq"}
    plain = requests_per_provider(get_brand(BRAND), 1)
    facts.save(BRAND, {"areas": ["Thane"], "closed_days": ["Sunday"]})
    assert requests_per_provider(get_brand(BRAND), 3) == 3 * (plain + 2)
    assert _plan(BRAND, f"groq={plain}", monkeypatch, samples=1)[1] is not None


def test_the_published_groq_limit_applies_by_default(keys, monkeypatch):
    keys |= {"groq"}
    assert _plan(BRAND, "", monkeypatch, samples=3)[1] is None
    assert "limit is 100" in _plan(BRAND, "", monkeypatch, samples=10)[1]


def test_a_due_run_waits_for_another_day_when_todays_requests_are_used(keys, monkeypatch):
    from app.collection import trace

    keys |= {"groq"}
    record, _ = _plan(BRAND, "", monkeypatch, samples=3)
    schedules.save_schedule(record)
    due = datetime.fromisoformat(record["next_run_at"])
    call = {"provider_id": "groq", "purpose": "run", "at": due.isoformat()}
    monkeypatch.setattr(trace, "load", lambda: [call] * 60)
    jobs = _Jobs()
    _scheduler(jobs).tick(due)
    assert jobs.submitted == [] and schedules.get_schedule(BRAND)["last_outcome"] == "skipped_quota"
    _scheduler(jobs).tick(due + timedelta(days=1))  # yesterday's requests no longer count
    assert len(jobs.submitted) == 1 and schedules.get_schedule(BRAND)["last_outcome"] == "started"
