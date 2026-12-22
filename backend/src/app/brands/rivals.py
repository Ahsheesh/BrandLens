"""The owner's choices about discovered rivals — `DATA_DIR/rivals/<brand_key>.json`.

`dismissed`: "not a rival", never suggested again. `tracked`: rivals added to a *pilot* brand,
whose own setup is code; user-created brands keep theirs in `brands.json`. This module is
storage only (the registry reads it); `registry.track_rival` holds the rules.
"""

from __future__ import annotations

import json
from pathlib import Path

from app import paths

MAX_DISMISSED = 200


def _path_for(brand_key: str) -> Path:
    if not brand_key or "/" in brand_key or "\\" in brand_key or brand_key.startswith("."):
        raise ValueError(f"Invalid brand_key {brand_key!r}")
    return paths.DATA_DIR / "rivals" / f"{brand_key}.json"


def load(brand_key: str) -> dict[str, list[str]]:
    """{"tracked", "dismissed"}; empty lists when nothing was saved or the file is corrupt."""
    try:
        data = json.loads(_path_for(brand_key).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    data = data if isinstance(data, dict) else {}
    return {k: [n for n in data.get(k) or [] if isinstance(n, str) and n] for k in ("tracked", "dismissed")}


def _save(brand_key: str, choices: dict[str, list[str]]) -> None:
    from app.tracking.store import write_atomic

    write_atomic(_path_for(brand_key), json.dumps(choices, indent=2, ensure_ascii=False))


def _without(names: list[str], name: str) -> list[str]:
    return [n for n in names if n.casefold() != name.casefold()]


def track(brand_key: str, name: str) -> None:
    c = load(brand_key)
    _save(brand_key, {"tracked": [*_without(c["tracked"], name), name], "dismissed": _without(c["dismissed"], name)})


def dismiss(brand_key: str, name: str) -> None:
    c = load(brand_key)
    c["dismissed"] = [*_without(c["dismissed"], name), name][-MAX_DISMISSED:]
    _save(brand_key, c)


def reset(brand_key: str, name: str) -> None:
    """Forget any choice about `name`."""
    c = load(brand_key)
    after = {k: _without(names, name) for k, names in c.items()}
    if after != c:
        _save(brand_key, after)
