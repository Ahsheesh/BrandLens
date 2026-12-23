"""Source checks: which pages AI answers cite, kept apart from tracking runs."""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE source_checks (
            seq        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            brand_key  text NOT NULL,
            check_id   text NOT NULL,
            created_at timestamptz NOT NULL,
            record     json NOT NULL,
            answers    json NOT NULL,
            UNIQUE (brand_key, check_id)
        )
        """
    )


def downgrade() -> None:
    raise NotImplementedError("Restore a backup instead: dropping this table would delete every source check.")
