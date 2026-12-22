"""The background thread that starts scheduled runs, the source checks a web experiment needs, and
finishes interrupted runs.

One thread in the one server process (DEPLOY.md), started when the server starts serving. It only
works while the server is awake: a due time that passes while a free host is asleep is caught up,
once, when the server wakes.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

from app.orchestration import quota, schedules
from app.tracking import journal

log = logging.getLogger(__name__)

TICK_SECONDS = 30.0
# A live run saves an answer, or gives a provider up, well within this time (the longest single
# wait is one 180 s request; a provider without answers is dropped after 120 s). A journal quiet
# for longer belongs to a process that has died.
ABANDONED_AFTER = timedelta(minutes=10)
# How often experiments are looked at, and how long one that got no usable check waits to ask again.
EXPERIMENTS_EVERY = timedelta(minutes=10)
RETRY_SOURCE_CHECK_AFTER = timedelta(hours=20)


class Jobs(Protocol):
    def submit(self, brand_key: str, *, providers: str, samples: int, live: bool, trigger: str) -> dict[str, Any]: ...

    def list(self, brand_key: str | None = None) -> list[dict[str, Any]]: ...


class Scheduler:
    def __init__(
        self,
        jobs: Jobs,
        finish_run: Callable[[str, str], dict | None],
        known_brand: Callable[[str], bool],
        start_source_check: Callable[[str, str, int], object] | None = None,
    ):
        """`start_source_check(brand_key, provider_id, samples)` queues one, or raises ValueError
        with the reason it can't start now."""
        self._jobs = jobs
        self._finish_run = finish_run
        self._known_brand = known_brand
        self._start_source_check = start_source_check
        self._experiments_at: datetime | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._unfinishable: set[str] = set()  # run ids whose scoring failed; retried after a restart

    def start(self) -> None:
        if self._thread is None or not self._thread.is_alive():
            self._stop.clear()
            self._thread = threading.Thread(target=self._loop, name="scheduler", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.is_set():
            self.tick(datetime.now(UTC))
            self._stop.wait(TICK_SECONDS)

    def tick(self, now: datetime) -> None:
        """One pass. Never raises: a database blip or one bad schedule must not end the thread."""
        for step in (self.finish_abandoned_runs, self.start_due_runs, self.start_experiment_checks):
            try:
                step(now)
            except Exception as exc:  # noqa: BLE001 - see docstring
                log.warning("Scheduler: %s failed (%s)", step.__name__, type(exc).__name__)

    def start_due_runs(self, now: datetime) -> None:
        for record in schedules.list_schedules():
            due = record["next_run_at"]
            if not record["enabled"] or due is None or datetime.fromisoformat(due) > now:
                continue
            try:
                self._start(record, now)
            except Exception as exc:  # noqa: BLE001 - the other brands' schedules still run
                log.warning("Scheduled run for %s not started (%s)", record["brand_key"], type(exc).__name__)

    def _start(self, record: dict[str, Any], now: datetime) -> None:
        brand_key, due = record["brand_key"], record["next_run_at"]
        if not self._known_brand(brand_key):
            schedules.delete_schedule(brand_key)
            return
        updated = {**schedules.advance(record, now), "last_job_id": None}
        provider_ids: list[str] = []
        if any(j["status"] in ("queued", "running") and j["kind"] == "analysis" for j in self._jobs.list(brand_key)):
            updated["last_outcome"] = "skipped_busy"
        else:
            try:
                provider_ids = schedules.scheduled_provider_ids(record["providers"])
            except ValueError:
                pass
            if not provider_ids or schedules.is_live(provider_ids) != record["live"]:
                updated["last_outcome"] = "skipped_providers"
            elif not quota.room_today(brand_key, provider_ids, record["samples"], now):
                updated["last_outcome"] = "skipped_quota"
            else:
                updated["last_outcome"] = "started"
        # Move the due time on before starting: a crash in between misses one run instead of
        # repeating it on every restart.
        if not schedules.replace_if_due(updated, due):
            return
        if updated["last_outcome"] != "started":
            log.warning("Scheduled run for %s: %s", brand_key, updated["last_outcome"])
            return
        job = self._jobs.submit(
            brand_key, providers=",".join(provider_ids), samples=record["samples"], live=record["live"], trigger="schedule"
        )
        schedules.replace_if_due({**updated, "last_job_id": job["job_id"]}, updated["next_run_at"])

    def start_experiment_checks(self, now: datetime) -> None:
        """Source checks for web experiments. Normal runs come from the brand's schedule, but source
        checks have none: they repeat only while an experiment still needs them."""
        if self._start_source_check is None or (self._experiments_at and now - self._experiments_at < EXPERIMENTS_EVERY):
            return
        self._experiments_at = now
        from app.brands.registry import list_brands
        from app.tracking import experiments

        for brand in list_brands():
            key = brand.brand_key
            try:
                due = experiments.due_web_check(key, now)
                if due is None or any(
                    j["kind"] == "source_check" and now.timestamp() - j["created_at"] < RETRY_SOURCE_CHECK_AFTER.total_seconds()
                    for j in self._jobs.list(key)
                    # A check from before the experiment can't count for it, so it doesn't hold one up.
                    if j["created_at"] > datetime.fromisoformat(due["locked_at"]).timestamp()
                ):
                    continue
                self._start_source_check(key, due["providers"][0], due["samples"])
            except Exception as exc:  # noqa: BLE001 - the other brands' experiments still run
                log.warning("Experiment check for %s not started (%s)", key, type(exc).__name__)

    def finish_abandoned_runs(self, now: datetime) -> None:
        for run in journal.unfinished():
            if run.run_id in self._unfinishable or now - run.last_write < ABANDONED_AFTER:
                continue
            try:
                if not self._known_brand(run.brand_key):
                    journal.discard(run.brand_key, run.run_id)
                    continue
                stored = self._finish_run(run.brand_key, run.run_id)
            except Exception as exc:  # noqa: BLE001 - its answers stay in the journal
                self._unfinishable.add(run.run_id)
                log.warning("Interrupted run %s could not be scored (%s)", run.run_id, type(exc).__name__)
                continue
            if stored is not None:
                log.info("Interrupted run %s was scored from the %d answers it had collected",
                         run.run_id, stored["observation_count"])
