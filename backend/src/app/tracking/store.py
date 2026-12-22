"""Snapshot store (CONTRACT §3): every run's record and its raw AI answers.

With DATABASE_URL set, runs live in PostgreSQL (`runs` and `observations`, see app.db). Without
it they are files; the functions below behave the same either way.

File layout under `DATA_DIR/tracking/`:

    <brand_key>.jsonl                         one light snapshot record per line, append-only
                                              (metadata, scores, gaps, recommendations,
                                              mention_summary, counts) — the TrackingSnapshot
    <brand_key>/<run_id>.observations.jsonl   that run's raw observations, one per line
                                              (full LLM answers + mention spans) — RawObservation

History reads (`load_snapshots`: /snapshots, /runs, /brands, the runner) only parse the
light lines; `load_observations` / `get_snapshot(include_raw=True)` read one run's file.

Legacy: lines written before the split still inline `raw_observations`. Every reader
accepts them (the answers are taken from the line), and
`scripts/migrate_split_observations.py` rewrites them into the layout above.

Functions read `app.paths.DATA_DIR` at call time, so tests (or callers) can point the
store elsewhere with `monkeypatch.setattr(paths, "DATA_DIR", tmp_path)`.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

from app import db, paths
from app.db import tables
from app.tracking.snapshot import OBSERVATIONS_SUFFIX, legacy_run_id, split_observations

log = logging.getLogger(__name__)

_LEGACY_MARKER = b'"raw_observations"'


def _safe_name(value: str, what: str) -> str:
    if not value or "/" in value or "\\" in value or value.startswith("."):
        raise ValueError(f"Invalid {what} {value!r}")
    return value


def _tracking_dir() -> Path:
    return paths.DATA_DIR / "tracking"


def _path_for(brand_key: str) -> Path:
    return _tracking_dir() / f"{_safe_name(brand_key, 'brand_key')}.jsonl"


def snapshot_path(brand_key: str) -> Path:
    return _path_for(brand_key)


def observations_dir(brand_key: str) -> Path:
    return _tracking_dir() / _safe_name(brand_key, "brand_key")


def observations_path(brand_key: str, run_id: str) -> Path:
    return observations_dir(brand_key) / f"{_safe_name(run_id, 'run_id')}{OBSERVATIONS_SUFFIX}"


def metrics_cache_path(brand_key: str, run_id: str, config_hash: str, alias_signature: str) -> Path:
    """DATA_DIR/metrics/<brand_key>/<run_id>.<config>-<aliases>.json — metrics recomputed from a
    run's stored answers (app.tracking.rescore). Safe to delete: it is rebuilt on read."""
    name = f"{_safe_name(run_id, 'run_id')}.{config_hash[:12]}-{alias_signature[:12]}.json"
    return paths.DATA_DIR / "metrics" / _safe_name(brand_key, "brand_key") / name


def load_metrics(brand_key: str, run_id: str, config_hash: str, alias_signature: str) -> dict | None:
    """A run's metrics as recomputed under this metric config and competitor list, if saved. The
    metrics the run was stored with are in its record, which rescoring never changes."""
    if db.enabled():
        return tables.load_metrics(brand_key, run_id, config_hash, alias_signature)
    try:
        return json.loads(metrics_cache_path(brand_key, run_id, config_hash, alias_signature).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def save_metrics(brand_key: str, run_id: str, metrics: dict) -> None:
    """Keep recomputed metrics beside those of other versions (keyed by the metrics' own
    `metric_config_hash` and `alias_signature`)."""
    if db.enabled():
        tables.save_metrics(brand_key, run_id, metrics)
        return
    path = metrics_cache_path(brand_key, run_id, metrics["metric_config_hash"], metrics["alias_signature"])
    write_atomic(path, json.dumps(metrics, ensure_ascii=False, sort_keys=True))


def write_atomic(path: Path, text: str) -> None:
    """Write via a temp file + rename, so readers never see a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def dump_observations(raw_observations: list[dict]) -> str:
    return "".join(json.dumps(o, ensure_ascii=False) + "\n" for o in raw_observations)


def location(brand_key: str) -> str:
    """Where this brand's runs are stored, for people (CLI output)."""
    return "PostgreSQL" if db.enabled() else str(snapshot_path(brand_key))


def history_fingerprint(brand_key: str) -> str:
    """Changes whenever any stored snapshot record of the brand does."""
    if db.enabled():
        data = "\n".join(json.dumps(r, sort_keys=True) for r in tables.runs(brand_key)).encode("utf-8")
    else:
        path = _path_for(brand_key)
        data = path.read_bytes() if path.exists() else b""
    return hashlib.sha256(data).hexdigest()[:16] if data else "-"


def recorded_at(record: dict) -> datetime | None:
    """When the run was collected (UTC-aware); None for a record without a usable time."""
    raw = record.get("collection_completed_at") or record.get("collected_at") or record.get("collection_started_at")
    try:
        at = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    except ValueError:
        return None
    return at if at.tzinfo else at.replace(tzinfo=UTC)


def append_snapshot(record: dict) -> None:
    """Store one run with its answers. `record` is not modified.

    PostgreSQL: one transaction. Files: the observations file first (atomically), then the light
    snapshot line, so a crash in between leaves an orphan observations file, never a snapshot
    line pointing at missing answers."""
    brand_key = record["brand_key"]
    path = _path_for(brand_key)
    light, raw = split_observations(record)
    if db.enabled():
        run_id = light.get("run_id") or legacy_run_id(record)
        tables.insert_run(light, raw or [], run_id=run_id, sort_at=recorded_at(light) or datetime.now(UTC))
        return
    if raw is not None:
        obs_path = observations_path(brand_key, light["run_id"])
        write_atomic(obs_path, dump_observations(raw))
        light["observations_file"] = obs_path.name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(light, ensure_ascii=False) + "\n")


def _iter_records(brand_key: str) -> Iterator[dict]:
    """Stored records as written, oldest first; corrupt/partial lines are skipped."""
    path = _path_for(brand_key)
    if not path.exists():
        return
    with path.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(record, dict):
                yield record


def has_observations_file(brand_key: str, light: dict) -> bool:
    return (observations_dir(brand_key) / str(light.get("observations_file"))).exists()


def read_observations_file(brand_key: str, light: dict) -> list[dict]:
    name = light.get("observations_file") or f"{light.get('run_id')}{OBSERVATIONS_SUFFIX}"
    try:
        path = observations_dir(brand_key) / _safe_name(str(name), "observations_file")
    except ValueError:
        return []
    if not path.exists():
        if light.get("observations_file"):
            log.warning("Observations file missing for %s run %s: %s", brand_key, light.get("run_id"), path)
        return []
    out: list[dict] = []
    with path.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obs = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(obs, dict):
                out.append(obs)
    return out


def _with_raw(brand_key: str, light: dict, raw: list[dict] | None) -> dict:
    light["raw_observations"] = raw if raw is not None else read_observations_file(brand_key, light)
    return light


def load_snapshots(brand_key: str, *, include_raw: bool = False) -> list[dict]:
    """All snapshots for a brand, oldest first, as light records (no `raw_observations`;
    `observations_file` names the run's answers). Legacy inline lines are lightened in
    memory. `include_raw=True` attaches each run's observations — only for callers that
    really need every answer of every run."""
    if db.enabled():
        return tables.runs(brand_key, include_raw=include_raw)
    records: list[dict] = []
    for record in _iter_records(brand_key):
        light, raw = split_observations(record)
        records.append(_with_raw(brand_key, light, raw) if include_raw else light)
    return [record for _, record in in_time_order(records)]


def in_time_order(records: list[dict]) -> list[tuple[datetime, dict]]:
    """(time, record) pairs, oldest first. File order is almost always time order, but a run
    recovered after a crash is appended later than runs that finished after it. A record without
    a time keeps its place after the one before it."""
    timed: list[tuple[datetime, dict]] = []
    last = datetime.min.replace(tzinfo=UTC)
    for record in records:
        last = recorded_at(record) or last
        timed.append((last, record))
    return sorted(timed, key=lambda pair: pair[0])


def get_snapshot(brand_key: str, run_id: str, *, include_raw: bool = True) -> dict | None:
    """One run's snapshot, with its `raw_observations` attached unless `include_raw=False`.
    Matches legacy records by their derived run id too."""
    if db.enabled():
        return tables.run(brand_key, run_id, include_raw=include_raw)
    for record in _iter_records(brand_key):
        rid = record["run_id"] if "run_id" in record else legacy_run_id(record)
        if rid != run_id:
            continue
        light, raw = split_observations(record)
        return _with_raw(brand_key, light, raw) if include_raw else light
    return None


def load_observations(brand_key: str, run_id: str) -> list[dict] | None:
    """A run's raw observations (split file, or the legacy inline copy); None if the run
    is unknown."""
    snap = get_snapshot(brand_key, run_id, include_raw=True)
    return None if snap is None else snap["raw_observations"]


def legacy_inline_brands() -> list[str]:
    """Brands whose history still has lines with inline `raw_observations` (pre-split
    layout). Cheap byte scan — used for the one-line startup warning. Always empty with
    PostgreSQL: the importer splits runs as it copies them."""
    if db.enabled():
        return []
    directory = _tracking_dir()
    if not directory.is_dir():
        return []
    return sorted(p.stem for p in directory.glob("*.jsonl") if _LEGACY_MARKER in p.read_bytes())


def delete_brand_data(brand_key: str) -> None:
    """Remove all stored data for a brand: its snapshot history and observation files, any
    saved custom question list (`DATA_DIR/questions/<brand_key>.json`, written by
    app.querysets.custom) and its saved recommendation board (`DATA_DIR/boards/<brand_key>.json`,
    written by app.tracking.board). Missing files are not an error — deleting is idempotent.
    With PostgreSQL the brand's rows go too, and any files left from before the import."""
    if db.enabled():
        tables.delete_brand_rows(brand_key)
    _path_for(brand_key).unlink(missing_ok=True)
    shutil.rmtree(observations_dir(brand_key), ignore_errors=True)
    (paths.DATA_DIR / "questions" / f"{brand_key}.json").unlink(missing_ok=True)
    (paths.DATA_DIR / "boards" / f"{brand_key}.json").unlink(missing_ok=True)
    shutil.rmtree(paths.DATA_DIR / "metrics" / _safe_name(brand_key, "brand_key"), ignore_errors=True)
    (paths.DATA_DIR / "impact" / f"{brand_key}.jsonl").unlink(missing_ok=True)
    # Campaign Studio data: campaigns, their media and the brand's audit log. Imported here, not
    # at module level: app.distribution.store depends only on app.paths + types, but keeping the
    # import local means this module never pulls in the distribution package for plain reads.
    from app.distribution.store import delete_brand_campaigns

    delete_brand_campaigns(brand_key)
    # Connected social accounts (encrypted tokens): DATA_DIR/accounts/<brand_key>.json.
    from app.distribution.accounts import delete_brand as delete_brand_accounts

    delete_brand_accounts(brand_key)
    from app.collection.trace import forget_brand
    from app.orchestration.schedules import delete_schedule
    from app.tracking.journal import delete_brand as delete_brand_journal
    from app.tracking.source_store import delete_brand as delete_brand_source_checks

    delete_schedule(brand_key)
    delete_brand_journal(brand_key)
    delete_brand_source_checks(brand_key)
    forget_brand(brand_key)


def brand_keys_with_data() -> set[str]:
    if db.enabled():
        return tables.brand_keys_with_runs()
    directory = _tracking_dir()
    if not directory.is_dir():
        return set()
    return {p.stem for p in directory.glob("*.jsonl") if p.stat().st_size > 0}
