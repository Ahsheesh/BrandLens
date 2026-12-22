#!/bin/sh
# Runs as root only long enough to fix ownership of $DATA_DIR — covering both a fresh
# named volume (root-owned until something writes to it) and an existing volume from an
# older, root-only image — then drops to the unprivileged "app" user via setpriv
# (util-linux; present by default on python:3.11-slim/Debian) before touching any
# application code. If the container is *already* non-root (e.g. a platform that forces
# a UID), this whole branch is skipped and we're already the right user.
#
# After that: check/upgrade the snapshot storage layout, with DATABASE_URL set copy anything the
# database does not have yet, then seed offline synthetic demo
# data on first start (no runs stored) so the dashboard is never blank. Disable seeding
# with SEED_DEMO=0. Real runs are triggered from the UI / API / CLI and use whatever
# provider keys are in .env.local.
set -e

DATA_DIR="${DATA_DIR:-/data}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R app:app "$DATA_DIR"
  exec setpriv --reuid=app --regid=app --init-groups /usr/local/bin/docker-entrypoint.sh "$@"
fi

# From here on we're always the unprivileged "app" user.

echo "[entrypoint] Checking snapshot storage layout in ${DATA_DIR}..."
python scripts/migrate_split_observations.py --data-dir "$DATA_DIR" \
  || echo "[entrypoint] storage migration check failed (continuing; startup is not blocked)"

if [ -n "${DATABASE_URL:-}" ]; then
  echo "[entrypoint] Copying new files from ${DATA_DIR} into the database..."
  status=0
  python scripts/database.py import --data-dir "$DATA_DIR" || status=$?
  if [ "$status" = "2" ]; then
    echo "[entrypoint] The database can't be used; stopping instead of starting without the stored runs."
    exit 1
  elif [ "$status" != "0" ]; then
    echo "[entrypoint] Some files were not copied (see PROBLEM above); they are unchanged. Continuing."
  fi
fi

no_runs() {
  if [ -n "${DATABASE_URL:-}" ]; then
    python scripts/database.py is-empty
  else
    [ -z "$(ls -A "${DATA_DIR}/tracking" 2>/dev/null)" ]
  fi
}

if [ "${SEED_DEMO:-1}" = "1" ] && no_runs; then
  echo "[entrypoint] No runs stored yet; seeding synthetic demo data (3 rounds)..."
  for round in 1 2 3; do
    python scripts/run_tracking_loop.py --brand all --providers synthetic --samples 3 --round "$round" \
      || echo "[entrypoint] seeding round $round failed (continuing)"
  done
fi

exec "$@"
