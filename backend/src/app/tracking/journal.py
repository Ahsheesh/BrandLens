"""Answers of runs that are still collecting, saved one by one as they arrive.

A run is only stored once it has been scored (app.tracking.store). Until then its answers are here,
so a crash, a restart or a scoring error does not lose what the AI was already asked: the run can
be finished later from the journal (`pipeline.runner.finish_interrupted_run`). The entry is
removed when the run is stored, or when the user cancels it.

The `journal` table with DATABASE_URL set, else `DATA_DIR/collecting/<brand_key>/<run_id>.jsonl`:
the first line is the run's plan, every later line one raw observation.
"""

from __future__ import annotations

import json
import logging
import shutil
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError

from app import db, paths
from app.db import tables

log = logging.getLogger(__name__)
_LOCK = threading.Lock()


@dataclass(frozen=True)
class Unfinished:
    brand_key: str
    run_id: str
    last_write: datetime


def _dir(brand_key: str) -> Path:
    if not brand_key or "/" in brand_key or "\\" in brand_key or brand_key.startswith("."):
        raise ValueError(f"Invalid brand_key {brand_key!r}")
    return paths.DATA_DIR / "collecting" / brand_key


def write(brand_key: str, run_id: str, entry: dict) -> None:
    """Append the plan (first) or one answer. Best effort: the run goes on without its journal."""
    entry = {"at": datetime.now(UTC).isoformat(), **entry}
    try:
        if db.enabled():
            tables.journal_append(brand_key, run_id, entry)
            return
        path = _dir(brand_key) / f"{run_id}.jsonl"
        with _LOCK:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except (OSError, SQLAlchemyError) as exc:
        log.warning("Could not save an answer of a running check (%s)", type(exc).__name__)


def read(brand_key: str, run_id: str) -> tuple[dict | None, list[dict], datetime | None]:
    """(plan, answers, time of the last answer). A half-written last line is ignored."""
    if db.enabled():
        entries = tables.journal_read(run_id)
    else:
        path = _dir(brand_key) / f"{run_id}.jsonl"
        entries = []
        for line in path.read_text(encoding="utf-8").splitlines() if path.exists() else []:
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    plan = next((e["plan"] for e in entries if "plan" in e), None)
    answers = [e for e in entries if "answer" in e]
    last = datetime.fromisoformat(answers[-1]["at"]) if answers else None
    return plan, [e["answer"] for e in answers], last


def unfinished() -> list[Unfinished]:
    if db.enabled():
        return [Unfinished(*row) for row in tables.journal_runs()]
    root = paths.DATA_DIR / "collecting"
    if not root.is_dir():
        return []
    return [
        Unfinished(p.parent.name, p.stem, datetime.fromtimestamp(p.stat().st_mtime, UTC)) for p in sorted(root.glob("*/*.jsonl"))
    ]


def discard(brand_key: str, run_id: str) -> None:
    try:
        if db.enabled():
            tables.journal_delete(run_id)
        else:
            (_dir(brand_key) / f"{run_id}.jsonl").unlink(missing_ok=True)
    except (OSError, SQLAlchemyError) as exc:
        log.warning("Could not clear the journal of a finished check (%s)", type(exc).__name__)


def delete_brand(brand_key: str) -> None:
    """The brand's files. Its table rows go with `tables.delete_brand_rows`."""
    shutil.rmtree(_dir(brand_key), ignore_errors=True)
