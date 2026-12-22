"""PostgreSQL maintenance. Every command needs DATABASE_URL and first updates the schema.

    uv run python scripts/database.py import [--data-dir DIR] [--dry-run]
        Copy brands, runs with their answers, jobs, schedules, impact events and the AI request
        log from the files into the database. Safe to repeat; the files are only read.
    uv run python scripts/database.py is-empty
        Exit code 0 when no run is stored yet, 1 when there is one, 2 on an error.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from sqlalchemy.exc import SQLAlchemyError

from app import db, paths
from app.tracking import store


def _import(args: argparse.Namespace) -> int:
    from app.db.importer import import_files

    paths.DATA_DIR = args.data_dir.resolve()
    report = import_files(dry_run=args.dry_run)
    verb = "Would copy" if args.dry_run else "Copied"
    counts = ", ".join(f"{n} {kind}" for kind, n in sorted(report.copied.items())) or "nothing new"
    print(f"{verb} from {paths.DATA_DIR}: {counts}.")
    if report.already:
        print("Already in the database: " + ", ".join(f"{n} {kind}" for kind, n in sorted(report.already.items())) + ".")
    for problem in report.problems:
        print(f"PROBLEM: {problem}")
    return 1 if report.problems else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    importer = commands.add_parser("import")
    importer.add_argument("--data-dir", type=Path, default=paths.DATA_DIR)
    importer.add_argument("--dry-run", action="store_true", help="report what would be copied, change nothing")
    commands.add_parser("is-empty")
    args = parser.parse_args()
    if not db.enabled():
        print("DATABASE_URL is not set.")
        return 2
    try:
        if args.command == "import":
            return _import(args)
        return 1 if store.brand_keys_with_data() else 0
    except SQLAlchemyError as exc:
        # The driver's message can name the host and user, so only its type is printed.
        print(f"Could not use the database ({type(exc).__name__}). Check DATABASE_URL and that the server is running.")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
