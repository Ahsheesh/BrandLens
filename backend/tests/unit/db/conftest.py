"""PostgreSQL tests: skipped unless TEST_DATABASE_URL names a database they may WIPE."""

import os

import pytest
from sqlalchemy import make_url, text

from app import db, paths

URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture
def pg(tmp_path, monkeypatch):
    """A freshly migrated, empty database and an empty DATA_DIR; yields the DATA_DIR."""
    if not URL:
        pytest.skip("TEST_DATABASE_URL is not set")
    if "test" not in (make_url(URL).database or ""):
        pytest.fail("TEST_DATABASE_URL must name a database with 'test' in its name: these tests wipe it")
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    db.configure(URL)
    with db.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE"))
        c.execute(text("CREATE SCHEMA public"))
    db.configure(URL)  # reconnect, which migrates the empty schema
    yield tmp_path
    db.configure(None)
