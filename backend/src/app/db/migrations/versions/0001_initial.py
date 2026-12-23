"""Brands and their documents, runs, observations, jobs, schedules, impact events, AI request log.

Records are `json`, not `jsonb`: jsonb reorders keys and rewrites numbers, and a stored run must
read back exactly as written so its bundle still verifies.
"""

from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

TABLES = (
    """
    CREATE TABLE brands (
        brand_key  text PRIMARY KEY,
        position   bigint GENERATED ALWAYS AS IDENTITY,
        spec       json NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    # Edited questions, board, confirmed facts, rival choices: see app.brands.documents.
    """
    CREATE TABLE brand_documents (
        brand_key  text NOT NULL,
        kind       text NOT NULL,
        document   json NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (brand_key, kind)
    )
    """,
    # brand_key has no foreign key: the pilot brands are defined in code, and a brand can have
    # stored runs without a saved setup.
    """
    CREATE TABLE runs (
        seq         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        brand_key   text NOT NULL,
        run_id      text NOT NULL,
        sort_at     timestamptz NOT NULL,
        status      text,
        data_origin text,
        record      json NOT NULL,
        stored_at   timestamptz NOT NULL DEFAULT now()
    )
    """,
    "CREATE INDEX runs_history ON runs (brand_key, sort_at, seq)",
    "CREATE INDEX runs_by_id ON runs (brand_key, run_id)",
    """
    CREATE TABLE observations (
        run_seq     bigint NOT NULL REFERENCES runs (seq) ON DELETE CASCADE,
        position    integer NOT NULL,
        observation json NOT NULL,
        PRIMARY KEY (run_seq, position)
    )
    """,
    # Metrics recomputed under a later metric version. The run's own record is never changed.
    """
    CREATE TABLE run_metrics (
        brand_key       text NOT NULL,
        run_id          text NOT NULL,
        config_hash     text NOT NULL,
        alias_signature text NOT NULL,
        metrics         json NOT NULL,
        PRIMARY KEY (brand_key, run_id, config_hash, alias_signature)
    )
    """,
    """
    CREATE TABLE journal (
        seq       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id    text NOT NULL,
        brand_key text NOT NULL,
        at        timestamptz NOT NULL,
        entry     json NOT NULL
    )
    """,
    "CREATE INDEX journal_by_run ON journal (run_id, seq)",
    """
    CREATE TABLE jobs (
        job_id     text PRIMARY KEY,
        brand_key  text NOT NULL,
        kind       text NOT NULL,
        status     text NOT NULL,
        created_at double precision NOT NULL,
        record     json NOT NULL
    )
    """,
    """
    CREATE TABLE schedules (
        brand_key   text PRIMARY KEY,
        enabled     boolean NOT NULL,
        next_run_at timestamptz,
        record      json NOT NULL
    )
    """,
    "CREATE INDEX schedules_due ON schedules (next_run_at) WHERE enabled",
    """
    CREATE TABLE impact_events (
        seq       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        brand_key text NOT NULL,
        event     json NOT NULL
    )
    """,
    "CREATE INDEX impact_events_by_brand ON impact_events (brand_key, seq)",
    """
    CREATE TABLE llm_calls (
        seq               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        at                timestamptz NOT NULL,
        purpose           text NOT NULL,
        brand_key         text,
        run_id            text,
        query_id          text,
        sample            integer,
        attempt           integer NOT NULL,
        provider_id       text NOT NULL,
        model             text,
        ok                boolean NOT NULL,
        error             text,
        http_status       integer,
        latency_ms        integer NOT NULL,
        prompt_tokens     integer,
        completion_tokens integer,
        total_tokens      integer,
        truncated         boolean NOT NULL,
        cost_usd          double precision
    )
    """,
    "CREATE INDEX llm_calls_by_run ON llm_calls (run_id)",
    # What the importer has already copied. Kept when a brand is deleted, so the next import
    # does not bring the deleted brand back from old files.
    """
    CREATE TABLE import_log (
        kind        text NOT NULL,
        key         text NOT NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (kind, key)
    )
    """,
)


def upgrade() -> None:
    for statement in TABLES:
        op.execute(statement)


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead: dropping these tables would delete every run.")
