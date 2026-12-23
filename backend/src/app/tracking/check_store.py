"""Stored checks that are not tracking runs: source checks, language checks and website checks.

A check is its own record, never part of a tracking run, so runs, their metrics and their
verification are untouched by it. With DATABASE_URL set, each kind has a table; without it, two
files per check under `DATA_DIR/<kind>/<brand_key>/`:

    <check_id>.json           the record: what was found
    <check_id>.answers.json   the full answers behind it ([] when no AI was asked)
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from app import db, paths
from app.db import tables
from app.tracking.store import _safe_name, write_atomic

_ANSWERS = ".answers.json"


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise paths.DamagedFileError(path) from exc


class CheckStore:
    def __init__(self, kind: str):
        self.kind = kind  # the folder and the table (tables.CHECK_TABLES)

    def _root(self) -> Path:
        return paths.DATA_DIR / self.kind

    def _dir(self, brand_key: str) -> Path:
        return self._root() / _safe_name(brand_key, "brand_key")

    def record_files(self) -> list[Path]:
        return sorted(p for p in self._root().glob("*/*.json") if not p.name.endswith(_ANSWERS))

    def read_files(self, path: Path) -> tuple[dict, list[dict]]:
        return _read(path), _read(path.with_name(path.stem + _ANSWERS))

    def save(self, record: dict, answers: list[dict]) -> None:
        if db.enabled():
            tables.insert_check(self.kind, record, answers)
            return
        folder = self._dir(record["brand_key"])
        name = _safe_name(record["check_id"], "check_id")
        # The record last: a check is visible only once its answers are there.
        write_atomic(folder / f"{name}{_ANSWERS}", json.dumps(answers, ensure_ascii=False))
        write_atomic(folder / f"{name}.json", json.dumps(record, ensure_ascii=False))

    def load_all(self, brand_key: str) -> list[dict]:
        """Every check's record, oldest first, without the answers."""
        folder = self._dir(brand_key)
        if db.enabled():
            return tables.checks(self.kind, brand_key)
        records = [_read(p) for p in folder.glob("*.json") if not p.name.endswith(_ANSWERS)]
        return sorted(records, key=lambda r: (r["created_at"], r["check_id"]))

    def load_answers(self, brand_key: str, check_id: str) -> list[dict] | None:
        """None when there is no such check."""
        path = self._dir(brand_key) / f"{_safe_name(check_id, 'check_id')}{_ANSWERS}"
        if db.enabled():
            return tables.check_answers(self.kind, brand_key, check_id)
        return _read(path) if path.exists() else None

    def delete_brand(self, brand_key: str) -> None:
        """The files; `tables.delete_brand_rows` does the table."""
        shutil.rmtree(self._dir(brand_key), ignore_errors=True)


source_store = CheckStore("source_checks")
language_store = CheckStore("language_checks")
website_store = CheckStore("website_checks")
STORES = (source_store, language_store, website_store)
