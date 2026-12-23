"""Alembic environment. `app.db._migrate` passes an open connection; there is no CLI config."""

from alembic import context

context.configure(connection=context.config.attributes["connection"], target_metadata=None)
with context.begin_transaction():
    context.run_migrations()
