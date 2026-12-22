"""One JSON document per brand and kind: its edited questions, board, confirmed facts, rival
choices and Hindi and Marathi questions and names. The `brand_documents` table with DATABASE_URL set, else `DATA_DIR/<kind>/<brand_key>.json`.

Storage only: each caller checks what it loads, and says what a missing document means.
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

from app import db, paths
from app.db import tables

QUESTIONS = "questions"
BOARDS = "boards"
FACTS = "facts"
RIVALS = "rivals"
LANGUAGES = "languages"
KINDS = (QUESTIONS, BOARDS, FACTS, RIVALS, LANGUAGES)


def path_for(kind: str, brand_key: str) -> Path:
    if not brand_key or "/" in brand_key or "\\" in brand_key or brand_key.startswith("."):
        raise ValueError(f"Invalid brand_key {brand_key!r}")
    return paths.DATA_DIR / kind / f"{brand_key}.json"


def read_file(path: Path) -> dict | None:
    """None when the file is missing or damaged."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def load(kind: str, brand_key: str) -> dict | None:
    path = path_for(kind, brand_key)
    return tables.brand_document(kind, brand_key) if db.enabled() else read_file(path)


def save(kind: str, brand_key: str, document: dict) -> None:
    """Replace the document in one step: a crash part-way leaves the old one."""
    path = path_for(kind, brand_key)
    if db.enabled():
        tables.save_brand_document(kind, brand_key, document)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(document, f, indent=2, ensure_ascii=False)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):  # only left behind when the write or replace failed
            os.unlink(tmp)


def delete(kind: str, brand_key: str) -> None:
    """Idempotent. With PostgreSQL, a file left from before the import goes too."""
    path = path_for(kind, brand_key)
    if db.enabled():
        tables.delete_brand_document(kind, brand_key)
    path.unlink(missing_ok=True)
