"""Stored source checks (the Source Map): which pages AI answers cite with web search on.

A check is its own record, never part of a tracking run, so runs, their metrics and their
verification are untouched by it. With DATABASE_URL set, checks are rows of `source_checks`;
without it, two files each under `DATA_DIR/source_checks/<brand_key>/`:

    <check_id>.json           the record: ranked pages, gaps, recommendations, cells, counts
    <check_id>.answers.json   the full answers with their citations
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from app import db, paths
from app.db import tables
from app.tracking.store import _safe_name, write_atomic

_ANSWERS = ".answers.json"


def _root() -> Path:
    return paths.DATA_DIR / "source_checks"


def _dir(brand_key: str) -> Path:
    return _root() / _safe_name(brand_key, "brand_key")


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise paths.DamagedFileError(path) from exc


def record_files() -> list[Path]:
    return sorted(p for p in _root().glob("*/*.json") if not p.name.endswith(_ANSWERS))


def read_files(path: Path) -> tuple[dict, list[dict]]:
    return _read(path), _read(path.with_name(path.stem + _ANSWERS))


def save(record: dict, answers: list[dict]) -> None:
    if db.enabled():
        tables.insert_source_check(record, answers)
        return
    folder = _dir(record["brand_key"])
    name = _safe_name(record["check_id"], "check_id")
    # The record last: a check is visible only once its answers are there.
    write_atomic(folder / f"{name}{_ANSWERS}", json.dumps(answers, ensure_ascii=False))
    write_atomic(folder / f"{name}.json", json.dumps(record, ensure_ascii=False))


def load_all(brand_key: str) -> list[dict]:
    """Every check's record, oldest first, without the answers."""
    folder = _dir(brand_key)
    if db.enabled():
        return tables.source_checks(brand_key)
    records = [_read(p) for p in folder.glob("*.json") if not p.name.endswith(_ANSWERS)]
    return sorted(records, key=lambda r: (r["created_at"], r["check_id"]))


def load_answers(brand_key: str, check_id: str) -> list[dict] | None:
    """None when there is no such check."""
    path = _dir(brand_key) / f"{_safe_name(check_id, 'check_id')}{_ANSWERS}"
    if db.enabled():
        return tables.source_check_answers(brand_key, check_id)
    return _read(path) if path.exists() else None


def delete_brand(brand_key: str) -> None:
    """The files; `tables.delete_brand_rows` does the table."""
    shutil.rmtree(_dir(brand_key), ignore_errors=True)
