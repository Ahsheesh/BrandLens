"""Every SQL statement the app runs, one small function each. Callers check `db.enabled()` first."""

from __future__ import annotations

import json
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Connection, text

from app import db

CALL_FIELDS = (
    "at", "purpose", "brand_key", "run_id", "query_id", "sample", "attempt", "provider_id", "model", "ok", "error",
    "http_status", "latency_ms", "prompt_tokens", "completion_tokens", "total_tokens", "truncated", "cost_usd",
)


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


# --- brands


def brand_specs() -> list[dict]:
    with db.begin() as c:
        rows = c.execute(text("SELECT spec::text FROM brands ORDER BY position"))
        return [json.loads(r[0]) for r in rows]


def insert_brand(spec: dict, conn: Connection | None = None) -> bool:
    """False if the brand already exists."""
    if conn is None:
        with db.begin() as c:
            return insert_brand(spec, c)
    result = conn.execute(
        text("INSERT INTO brands (brand_key, spec) VALUES (:k, CAST(:s AS json)) ON CONFLICT DO NOTHING"),
        {"k": spec["brand_key"], "s": _dump(spec)},
    )
    return result.rowcount == 1


def update_brand(spec: dict) -> bool:
    with db.begin() as c:
        result = c.execute(
            text("UPDATE brands SET spec = CAST(:s AS json), updated_at = now() WHERE brand_key = :k"),
            {"k": spec["brand_key"], "s": _dump(spec)},
        )
        return result.rowcount == 1


def delete_brand(brand_key: str) -> bool:
    with db.begin() as c:
        return c.execute(text("DELETE FROM brands WHERE brand_key = :k"), {"k": brand_key}).rowcount == 1


# --- runs


def insert_run(light: dict, observations: list[dict], *, run_id: str, sort_at: datetime,
               conn: Connection | None = None) -> int:
    """The run and all its answers in one transaction: neither is ever visible without the other."""
    if conn is None:
        with db.begin() as c:
            return insert_run(light, observations, run_id=run_id, sort_at=sort_at, conn=c)
    seq = conn.execute(
        text(
            "INSERT INTO runs (brand_key, run_id, sort_at, status, data_origin, record) "
            "VALUES (:b, :r, :at, :st, :o, CAST(:rec AS json)) RETURNING seq"
        ),
        {"b": light["brand_key"], "r": run_id, "at": sort_at, "st": light.get("status"),
         "o": light.get("data_origin"), "rec": _dump(light)},
    ).scalar_one()
    if observations:
        conn.execute(
            text("INSERT INTO observations (run_seq, position, observation) VALUES (:s, :p, CAST(:o AS json))"),
            [{"s": seq, "p": i, "o": _dump(o)} for i, o in enumerate(observations)],
        )
    return seq


def run_by_seq(conn: Connection, seq: int) -> tuple[dict, list[dict]]:
    record = conn.execute(text("SELECT record::text FROM runs WHERE seq = :s"), {"s": seq}).scalar_one()
    return json.loads(record), _observations(conn, seq)


def _observations(conn: Connection, seq: int) -> list[dict]:
    rows = conn.execute(
        text("SELECT observation::text FROM observations WHERE run_seq = :s ORDER BY position"), {"s": seq}
    )
    return [json.loads(r[0]) for r in rows]


def runs(brand_key: str, *, include_raw: bool = False) -> list[dict]:
    with db.begin() as c:
        rows = c.execute(
            text("SELECT seq, record::text FROM runs WHERE brand_key = :b ORDER BY sort_at, seq"), {"b": brand_key}
        ).all()
        out = []
        for seq, record in rows:
            light = json.loads(record)
            if include_raw:
                light["raw_observations"] = _observations(c, seq)
            out.append(light)
        return out


def run(brand_key: str, run_id: str, *, include_raw: bool) -> dict | None:
    with db.begin() as c:
        row = c.execute(
            text("SELECT seq, record::text FROM runs WHERE brand_key = :b AND run_id = :r ORDER BY sort_at, seq LIMIT 1"),
            {"b": brand_key, "r": run_id},
        ).first()
        if row is None:
            return None
        light = json.loads(row[1])
        if include_raw:
            light["raw_observations"] = _observations(c, row[0])
        return light


def brand_keys_with_runs() -> set[str]:
    with db.begin() as c:
        return {r[0] for r in c.execute(text("SELECT DISTINCT brand_key FROM runs"))}


def delete_brand_rows(brand_key: str) -> None:
    """Everything stored for a brand except its setup. The request log keeps its counts (they are
    the server's quota use, not the brand's data) but no longer names the brand."""
    with db.begin() as c:
        for table in ("runs", "run_metrics", "journal", "schedules", "impact_events", "brand_documents", *CHECK_TABLES):
            c.execute(text(f"DELETE FROM {table} WHERE brand_key = :b"), {"b": brand_key})  # noqa: S608 - fixed names
        c.execute(text("UPDATE llm_calls SET brand_key = NULL WHERE brand_key = :b"), {"b": brand_key})


# --- one JSON document per brand and kind (app.brands.documents)


def brand_document(kind: str, brand_key: str) -> dict | None:
    with db.begin() as c:
        row = c.execute(
            text("SELECT document::text FROM brand_documents WHERE brand_key = :b AND kind = :k"),
            {"b": brand_key, "k": kind},
        ).first()
        return None if row is None else json.loads(row[0])


def save_brand_document(kind: str, brand_key: str, document: dict, conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return save_brand_document(kind, brand_key, document, c)
    conn.execute(
        text("INSERT INTO brand_documents (brand_key, kind, document) VALUES (:b, :k, CAST(:d AS json)) "
             "ON CONFLICT (brand_key, kind) DO UPDATE SET document = EXCLUDED.document, updated_at = now()"),
        {"b": brand_key, "k": kind, "d": _dump(document)},
    )


def delete_brand_document(kind: str, brand_key: str) -> None:
    with db.begin() as c:
        c.execute(text("DELETE FROM brand_documents WHERE brand_key = :b AND kind = :k"), {"b": brand_key, "k": kind})


# --- rescored metrics


def load_metrics(brand_key: str, run_id: str, config_hash: str, alias_signature: str) -> dict | None:
    with db.begin() as c:
        row = c.execute(
            text("SELECT metrics::text FROM run_metrics WHERE brand_key = :b AND run_id = :r "
                 "AND config_hash = :c AND alias_signature = :a"),
            {"b": brand_key, "r": run_id, "c": config_hash, "a": alias_signature},
        ).first()
        return None if row is None else json.loads(row[0])


def save_metrics(brand_key: str, run_id: str, metrics: dict) -> None:
    with db.begin() as c:
        c.execute(
            text("INSERT INTO run_metrics (brand_key, run_id, config_hash, alias_signature, metrics) "
                 "VALUES (:b, :r, :c, :a, CAST(:m AS json)) "
                 "ON CONFLICT (brand_key, run_id, config_hash, alias_signature) DO UPDATE SET metrics = EXCLUDED.metrics"),
            {"b": brand_key, "r": run_id, "c": metrics["metric_config_hash"], "a": metrics["alias_signature"],
             "m": _dump(metrics)},
        )


# --- journal of runs still collecting


def journal_append(brand_key: str, run_id: str, entry: dict, conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return journal_append(brand_key, run_id, entry, c)
    conn.execute(
        text("INSERT INTO journal (run_id, brand_key, at, entry) "
             "VALUES (:r, :b, CAST(:at AS timestamptz), CAST(:e AS json))"),
        {"r": run_id, "b": brand_key, "at": entry["at"], "e": _dump(entry)},
    )
    return None


def journal_read(run_id: str) -> list[dict]:
    with db.begin() as c:
        rows = c.execute(text("SELECT entry::text FROM journal WHERE run_id = :r ORDER BY seq"), {"r": run_id})
        return [json.loads(r[0]) for r in rows]


def journal_runs() -> list[tuple[str, str, datetime]]:
    with db.begin() as c:
        rows = c.execute(text("SELECT brand_key, run_id, max(at) FROM journal GROUP BY brand_key, run_id ORDER BY 3"))
        return [(r[0], r[1], r[2]) for r in rows]


def journal_delete(run_id: str) -> None:
    with db.begin() as c:
        c.execute(text("DELETE FROM journal WHERE run_id = :r"), {"r": run_id})


# --- jobs


def save_job(job: dict, conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return save_job(job, c)
    conn.execute(
        text(
            "INSERT INTO jobs (job_id, brand_key, kind, status, created_at, record) "
            "VALUES (:id, :b, :k, :st, :at, CAST(:rec AS json)) "
            "ON CONFLICT (job_id) DO UPDATE SET status = EXCLUDED.status, record = EXCLUDED.record"
        ),
        {"id": job["job_id"], "b": job.get("brand_key") or "", "k": job.get("kind") or "analysis",
         "st": job.get("status") or "", "at": float(job.get("created_at") or 0.0), "rec": _dump(job)},
    )
    return None


def jobs() -> list[dict]:
    with db.begin() as c:
        return [json.loads(r[0]) for r in c.execute(text("SELECT record::text FROM jobs ORDER BY created_at, job_id"))]


def claim_job(job_id: str) -> bool:
    """Move a queued job to running. False only when another process already took or ended it."""
    with db.begin() as c:
        row = c.execute(text("SELECT status FROM jobs WHERE job_id = :id FOR UPDATE"), {"id": job_id}).first()
        if row is None:  # its first save failed; nobody else can know about it
            return True
        if row[0] != "queued":
            return False
        c.execute(text("UPDATE jobs SET status = 'running' WHERE job_id = :id"), {"id": job_id})
        return True


def delete_job(job_id: str) -> None:
    with db.begin() as c:
        c.execute(text("DELETE FROM jobs WHERE job_id = :id"), {"id": job_id})


# --- schedules


def schedules() -> list[dict]:
    with db.begin() as c:
        return [json.loads(r[0]) for r in c.execute(text("SELECT record::text FROM schedules ORDER BY brand_key"))]


def save_schedule(record: dict, conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return save_schedule(record, c)
    conn.execute(
        text(
            "INSERT INTO schedules (brand_key, enabled, next_run_at, record) "
            "VALUES (:b, :e, CAST(:n AS timestamptz), CAST(:r AS json)) "
            "ON CONFLICT (brand_key) DO UPDATE SET enabled = EXCLUDED.enabled, "
            "next_run_at = EXCLUDED.next_run_at, record = EXCLUDED.record"
        ),
        {"b": record["brand_key"], "e": record["enabled"], "n": record["next_run_at"], "r": _dump(record)},
    )
    return None


def replace_schedule_if_due(record: dict, expected_next: str) -> bool:
    """Save `record` only if the stored schedule is still enabled and due at `expected_next`, so
    one due time starts one run even if two server processes overlap during a deploy."""
    with db.begin() as c:
        result = c.execute(
            text(
                "UPDATE schedules SET next_run_at = CAST(:n AS timestamptz), record = CAST(:r AS json) "
                "WHERE brand_key = :b AND enabled AND next_run_at = CAST(:old AS timestamptz)"
            ),
            {"b": record["brand_key"], "n": record["next_run_at"], "r": _dump(record), "old": expected_next},
        )
        return result.rowcount == 1


def delete_schedule(brand_key: str) -> bool:
    with db.begin() as c:
        return c.execute(text("DELETE FROM schedules WHERE brand_key = :b"), {"b": brand_key}).rowcount == 1


# --- impact ledger (append-only; event types are the caller's business)


def append_impact_event(brand_key: str, event: dict, conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return append_impact_event(brand_key, event, c)
    conn.execute(
        text("INSERT INTO impact_events (brand_key, event) VALUES (:b, CAST(:e AS json))"),
        {"b": brand_key, "e": _dump(event)},
    )
    return None


def impact_events(brand_key: str) -> list[dict]:
    with db.begin() as c:
        rows = c.execute(text("SELECT event::text FROM impact_events WHERE brand_key = :b ORDER BY seq"), {"b": brand_key})
        return [json.loads(r[0]) for r in rows]


# --- checks that are not tracking runs (app.tracking.check_store)


# One table per kind, all with the same columns.
CHECK_TABLES = ("source_checks", "language_checks", "website_checks")


def _check_table(kind: str) -> str:
    if kind not in CHECK_TABLES:  # the name goes into the SQL text
        raise ValueError(f"unknown kind of check {kind!r}")
    return kind


def insert_check(kind: str, record: dict, answers: list[dict], conn: Connection | None = None) -> None:
    if conn is None:
        with db.begin() as c:
            return insert_check(kind, record, answers, c)
    conn.execute(
        text(f"INSERT INTO {_check_table(kind)} (brand_key, check_id, created_at, record, answers) "  # noqa: S608 - fixed names
             "VALUES (:b, :i, CAST(:at AS timestamptz), CAST(:r AS json), CAST(:a AS json))"),
        {"b": record["brand_key"], "i": record["check_id"], "at": record["created_at"], "r": _dump(record), "a": _dump(answers)},
    )
    return None


def checks(kind: str, brand_key: str) -> list[dict]:
    """Every check's record, oldest first, without the answers."""
    with db.begin() as c:
        rows = c.execute(
            text(f"SELECT record::text FROM {_check_table(kind)} WHERE brand_key = :b ORDER BY created_at, seq"),  # noqa: S608
            {"b": brand_key},
        )
        return [json.loads(r[0]) for r in rows]


def check_answers(kind: str, brand_key: str, check_id: str) -> list[dict] | None:
    with db.begin() as c:
        row = c.execute(
            text(f"SELECT answers::text FROM {_check_table(kind)} WHERE brand_key = :b AND check_id = :i"),  # noqa: S608
            {"b": brand_key, "i": check_id},
        ).first()
        return None if row is None else json.loads(row[0])


# --- AI request log


def insert_calls(calls: Iterable[dict], conn: Connection | None = None) -> None:
    rows = [{f: call.get(f) for f in CALL_FIELDS} for call in calls]
    if not rows:
        return
    if conn is None:
        with db.begin() as c:
            return insert_calls(rows, c)
    values = ", ".join(f"CAST(:{f} AS timestamptz)" if f == "at" else f":{f}" for f in CALL_FIELDS)
    conn.execute(text(f"INSERT INTO llm_calls ({', '.join(CALL_FIELDS)}) VALUES ({values})"), rows)


def calls(run_id: str | None = None) -> list[dict]:
    where = "WHERE run_id = :r" if run_id is not None else ""
    with db.begin() as c:
        rows = c.execute(
            text(f"SELECT {', '.join(CALL_FIELDS)} FROM llm_calls {where} ORDER BY at, seq"),
            {"r": run_id} if run_id is not None else {},
        ).mappings()
        return [{**r, "at": r["at"].astimezone(UTC).isoformat()} for r in rows]


# --- import log


def mark_imported(conn: Connection, kind: str, key: str) -> bool:
    """True the first time (kind, key) is seen."""
    result = conn.execute(
        text("INSERT INTO import_log (kind, key) VALUES (:k, :key) ON CONFLICT DO NOTHING"), {"k": kind, "key": key}
    )
    return result.rowcount == 1
