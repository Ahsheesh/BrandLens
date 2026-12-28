"""Tests never touch a real database: DATABASE_URL from the shell or .env.local is ignored.

The PostgreSQL tests opt in with TEST_DATABASE_URL (see tests/unit/db)."""

from app import db, tracing

db.configure(None)
tracing.disable()  # nothing is sent from tests, whatever .env.local says
