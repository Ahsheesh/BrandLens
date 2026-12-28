"""PostgreSQL access: one lazily created engine, configured by DATABASE_URL.

DATABASE_URL set   -> brands, runs (with their raw answers), jobs, schedules, impact events and
                      the AI request log live in PostgreSQL.
DATABASE_URL unset -> the same data lives in JSON/JSONL files under DATA_DIR, so the offline demo
                      needs no database.

Nothing outside `app/db/` writes SQL. The storage modules (`tracking.store`, `brands.registry`,
`interface.job_store`, `orchestration.schedules`, `tracking.impact_ledger`, `collection.trace`)
ask `db.enabled()` and call the matching function here, so their callers never know which one is
in use. The schema is migrated (Alembic, `migrations/`) the first time a process connects.

The URL holds a password: it is never logged and never part of an error message we build.
"""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import Connection, Engine, create_engine, text

_MIGRATIONS = Path(__file__).resolve().parent / "migrations"
_MIGRATION_LOCK_ID = 7_266_301  # any constant: serialises migrations between processes

_lock = threading.RLock()
_configured = False
_url: str | None = None
_engine: Engine | None = None


def normalize_url(raw: str | None) -> str | None:
    """Hosts hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the driver named."""
    if raw is None or not raw.strip():
        return None
    raw = raw.strip()
    for prefix in ("postgresql+psycopg://", "postgresql://", "postgres://"):
        if raw.startswith(prefix):
            return "postgresql+psycopg://" + raw.removeprefix(prefix)
    raise ValueError("DATABASE_URL must start with postgresql:// or postgres://")


def configure(url: str | None) -> None:
    """Point this process at a database, or (None) at the files. Tests and scripts only; the app
    reads DATABASE_URL by itself on first use."""
    global _configured, _url, _engine
    with _lock:
        if _engine is not None:
            _engine.dispose()
        _engine = None
        _url = normalize_url(url)
        _configured = True


def enabled() -> bool:
    global _configured, _url
    if not _configured:
        with _lock:
            if not _configured:
                from app.config.settings import Settings

                _url = normalize_url(Settings().database_url)
                _configured = True
    return _url is not None


def engine() -> Engine:
    """The engine, created and migrated to the newest schema on first use."""
    global _engine
    if not enabled():
        raise RuntimeError("DATABASE_URL is not set")
    with _lock:
        if _engine is None:
            created = create_engine(_url, pool_pre_ping=True, pool_size=5, connect_args={"connect_timeout": 10})
            _migrate(created)
            _engine = created
        return _engine


def _migrate(target: Engine) -> None:
    from alembic import command
    from alembic.config import Config

    config = Config()
    config.set_main_option("script_location", str(_MIGRATIONS))
    with target.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": _MIGRATION_LOCK_ID})
        config.attributes["connection"] = conn
        command.upgrade(config, "head")


@contextmanager
def begin() -> Iterator[Connection]:
    """One transaction: committed on success, rolled back on any exception."""
    with engine().begin() as conn:
        yield conn


def works() -> bool:
    """The database answers. Used by /health."""
    try:
        with begin() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:  # noqa: BLE001 - whatever is wrong, the answer is "no"
        return False
