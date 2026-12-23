"""Language checks and website checks, stored like source checks."""

from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("language_checks", "website_checks"):
        op.execute(
            f"""
            CREATE TABLE {table} (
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
    raise NotImplementedError("Restore a backup instead: dropping these tables would delete every check in them.")
