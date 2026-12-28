"""Leaf module owning `DATA_DIR` — the one data root shared by the tracking store, the
custom question-set store, the recommendation board and the brand registry.

Imports nothing from `app`, so anything in the app can depend on it without creating an
import cycle (architecture review point #3: `brands/registry.py` and
`collection/registry.py` used to reach `DATA_DIR` through `app.tracking.store`, which made
those modules depend on storage infrastructure, and one of them needed a lazy import just
to avoid the cycle).

Callers read `paths.DATA_DIR` as a module attribute at call time (`import app.paths as
paths; ... paths.DATA_DIR ...`), never via `from app.paths import DATA_DIR`, so tests can
redirect it with `monkeypatch.setattr(paths, "DATA_DIR", tmp_path)` and every caller sees
the new value.
"""

from __future__ import annotations

import os
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parents[2]  # backend/src/app/paths.py -> backend
DATA_DIR = Path(os.environ.get("DATA_DIR", _BACKEND_DIR / "data"))


def writable() -> bool:
    """DATA_DIR, or the folder it would be made in, can be written to. Used by /health."""
    path = DATA_DIR
    while not path.exists() and path != path.parent:
        path = path.parent
    return path.is_dir() and os.access(path, os.W_OK | os.X_OK)


class DamagedFileError(RuntimeError):
    """A saved file exists but can't be read, so rewriting it would erase what it holds. The
    message names the file and is safe to show."""

    def __init__(self, path: Path):
        super().__init__(f"The saved file {path.name} is damaged. Nothing was changed; repair it or restore a copy first")
