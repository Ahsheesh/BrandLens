"""Where job records are kept: the `jobs` table with DATABASE_URL set, else one file per job,
`DATA_DIR/jobs/<job_id>.json`. `JobManager` holds the live copy; this is what survives a restart.

Saving is best effort, because losing a progress update must never fail the run it describes.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import tempfile
from pathlib import Path
from typing import Any

from sqlalchemy.exc import SQLAlchemyError

from app import db, paths
from app.db import tables

log = logging.getLogger(__name__)


def _dir() -> Path:
    return paths.DATA_DIR / "jobs"


def save(job: dict[str, Any]) -> None:
    try:
        if db.enabled():
            tables.save_job(job)
        else:
            _write_file(job)
    except (OSError, SQLAlchemyError) as exc:
        log.warning("Could not save job state (%s)", type(exc).__name__)


def _write_file(job: dict[str, Any]) -> None:
    directory = _dir()
    directory.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=directory, prefix=f".{job['job_id']}-", suffix=".json.tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(job, f, ensure_ascii=False)
        os.replace(tmp_name, directory / f"{job['job_id']}.json")
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp_name)
        raise


def claim(job_id: str) -> bool:
    """Take a queued job for this process. False when another server process (the old and new one
    overlap during a deploy) already has it. The file store has a single process, so always True."""
    if not db.enabled():
        return True
    try:
        return tables.claim_job(job_id)
    except SQLAlchemyError as exc:
        log.warning("Could not claim a job (%s); running it here", type(exc).__name__)
        return True


def delete(job_id: str) -> None:
    try:
        if db.enabled():
            tables.delete_job(job_id)
        else:
            (_dir() / f"{job_id}.json").unlink(missing_ok=True)
    except (OSError, SQLAlchemyError) as exc:
        log.warning("Could not delete an old job record (%s)", type(exc).__name__)


def load_all() -> list[dict[str, Any]]:
    """Every readable job record, oldest first."""
    return tables.jobs() if db.enabled() else read_files()


def read_files() -> list[dict[str, Any]]:
    records = []
    for path in sorted(_dir().glob("*.json")) if _dir().is_dir() else []:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and isinstance(data.get("job_id"), str):
            records.append(data)
    return sorted(records, key=lambda r: r.get("created_at") or 0.0)
