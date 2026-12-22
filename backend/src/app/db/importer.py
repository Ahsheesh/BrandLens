"""Copy the JSON/JSONL files under DATA_DIR into PostgreSQL.

Safe to run on every start: each item is copied once (`import_log`), so a second run adds nothing,
an edit made since is not overwritten, and a brand deleted since does not come back. The files are
only read. Each brand's runs are copied in one transaction and read back before it commits, so a
history is either there exactly as it was or not there at all.

Campaigns, media and connected accounts are not copied: they are still files.
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import Connection

from app import db, paths
from app.brands import documents
from app.brands.registry import read_brands_file
from app.collection import trace
from app.db import tables
from app.interface import job_store
from app.orchestration import schedules
from app.tracking import store
from app.tracking.check_store import STORES, CheckStore
from app.tracking.snapshot import legacy_run_id, split_observations


@dataclass
class Report:
    copied: Counter = field(default_factory=Counter)
    already: Counter = field(default_factory=Counter)
    problems: list[str] = field(default_factory=list)


class ReadBackMismatchError(RuntimeError):
    """A run did not read back as it was written; its brand's import was rolled back."""


def import_files(*, dry_run: bool = False) -> Report:
    """Copy everything not copied before. A damaged file or line is reported in `problems` and the
    rest is still copied; nothing about it is logged as imported, so a repaired file is picked up
    next time."""
    if not db.enabled():
        raise RuntimeError("DATABASE_URL is not set")
    report = Report()
    root = paths.DATA_DIR
    steps: list[tuple[str, Callable[[Connection, Report], None]]] = [("brands.json", _brands), ("schedules.json", _schedules)]
    steps += [
        (f"{kind}/{p.name}", lambda c, r, k=kind, p=p: _document(c, r, k, p))
        for kind in documents.KINDS
        for p in sorted((root / kind).glob("*.json"))
    ]
    steps += [(p.name, lambda c, r, p=p: _runs(c, r, p)) for p in sorted((root / "tracking").glob("*.jsonl"))]
    steps += [(p.name, lambda c, r, p=p: _impact(c, r, p)) for p in sorted((root / "impact").glob("*.jsonl"))]
    steps += [(p.name, lambda c, r, p=p: _calls(c, r, p)) for p in sorted((root / "calls").glob("*.jsonl"))]
    steps += [(p.name, lambda c, r, p=p: _journal(c, r, p)) for p in sorted((root / "collecting").glob("*/*.jsonl"))]
    steps += [(p.name, lambda c, r, s=s, p=p: _check(c, r, s, p)) for s in STORES for p in s.record_files()]
    steps.append(("jobs", _jobs))
    for name, step in steps:
        partial = Report()
        try:
            with db.begin() as conn:
                step(conn, partial)
                if dry_run:
                    conn.rollback()
        except (paths.DamagedFileError, ReadBackMismatchError, UnicodeDecodeError) as exc:
            report.problems.append(f"{name}: {exc}")
            continue
        report.copied += partial.copied
        report.already += partial.already
        report.problems += partial.problems
    return report


def _once(conn: Connection, report: Report, kind: str, key: str) -> bool:
    first = tables.mark_imported(conn, kind, key)
    (report.copied if first else report.already)[kind] += 1
    return first


def _lines(path: Path, report: Report) -> Iterator[dict]:
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            value = json.loads(line)
        except json.JSONDecodeError:
            value = None
        if isinstance(value, dict):
            yield value
        else:
            report.problems.append(f"{path.name} line {number}: damaged, not copied (the file is unchanged)")


def _keys(scope: str, records: list[dict]) -> list[str]:
    """A stable key per record: its content, plus a counter for exact repeats."""
    seen: Counter = Counter()
    out = []
    for record in records:
        digest = hashlib.sha256(json.dumps(record, sort_keys=True).encode("utf-8")).hexdigest()
        seen[digest] += 1
        out.append(f"{scope}:{digest}:{seen[digest]}")
    return out


def _brands(conn: Connection, report: Report) -> None:
    path = paths.DATA_DIR / "brands.json"
    for spec in read_brands_file(path) if path.exists() else []:
        if _once(conn, report, "brands", spec["brand_key"]):
            tables.insert_brand(spec, conn)


def _schedules(conn: Connection, report: Report) -> None:
    for record in schedules.read_file(paths.DATA_DIR / "schedules.json"):
        if _once(conn, report, "schedules", record["brand_key"]):
            tables.save_schedule(record, conn)


def _document(conn: Connection, report: Report, kind: str, path: Path) -> None:
    document = documents.read_file(path)
    if document is None:
        raise paths.DamagedFileError(path)
    if _once(conn, report, kind, path.stem):
        tables.save_brand_document(kind, path.stem, document, conn)


def _runs(conn: Connection, report: Report, path: Path) -> None:
    brand_key = path.stem
    rows = []
    for stored in _lines(path, report):
        light, raw = split_observations(stored)
        light.setdefault("brand_key", brand_key)
        if raw is None:
            if light.get("observations_file") and not store.has_observations_file(brand_key, light):
                report.problems.append(f"{path.name}: run {light.get('run_id')} has no answers file; copied without answers")
            raw = store.read_observations_file(brand_key, light)
        rows.append((light, raw, light.get("run_id") or legacy_run_id(stored)))
    # Without `observations_file`, so splitting an old inline history first changes no key.
    keys = _keys(brand_key, [{k: v for k, v in light.items() if k != "observations_file"} for light, _, _ in rows])
    times = {id(record): at for at, record in store.in_time_order([light for light, _, _ in rows])}
    for (light, raw, run_id), key in zip(rows, keys, strict=True):
        if not _once(conn, report, "runs", key):
            continue
        seq = tables.insert_run(light, raw, run_id=run_id, sort_at=times[id(light)], conn=conn)
        if tables.run_by_seq(conn, seq) != (light, raw):
            raise ReadBackMismatchError(f"run {run_id} did not read back as written; nothing from this file was copied")
        report.copied["answers"] += len(raw)


def _impact(conn: Connection, report: Report, path: Path) -> None:
    events = list(_lines(path, report))
    for event, key in zip(events, _keys(path.stem, events), strict=True):
        if _once(conn, report, "impact events", key):
            tables.append_impact_event(path.stem, event, conn)


def _calls(conn: Connection, report: Report, path: Path) -> None:
    calls = trace.read_file(path)
    new = [c for c, key in zip(calls, _keys(path.stem, calls), strict=True) if _once(conn, report, "AI requests", key)]
    tables.insert_calls(new, conn)


def _journal(conn: Connection, report: Report, path: Path) -> None:
    if _once(conn, report, "unfinished runs", path.stem):
        for entry in _lines(path, report):
            tables.journal_append(path.parent.name, path.stem, entry, conn)


def _check(conn: Connection, report: Report, store: CheckStore, path: Path) -> None:
    record, answers = store.read_files(path)
    if _once(conn, report, store.kind.replace("_", " "), f"{record['brand_key']}:{record['check_id']}"):
        tables.insert_check(store.kind, record, answers, conn)


def _jobs(conn: Connection, report: Report) -> None:
    for job in job_store.read_files():
        if _once(conn, report, "jobs", job["job_id"]):
            tables.save_job(job, conn)
