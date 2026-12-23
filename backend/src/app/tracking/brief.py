"""Gathers what the weekly brief needs from the stores; `app.analysis.brief` decides what it says."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.analysis.brief import build_brief, comparison_base
from app.analysis.matching import match
from app.brands.registry import SELF_ENTITY_ID
from app.orchestration import schedules
from app.tracking import board, experiments, impact_ledger, store
from app.tracking.check_store import source_store

CLOSED_COLUMNS = ("done", "rejected")


def _open_recommendations(record: dict | None, cards: dict) -> tuple[list[dict], dict[str, dict]]:
    """(the newest run's suggestions that are not done or rejected, best first; its gaps by id)."""
    gaps = {g["gap_id"]: g for g in (record or {}).get("gaps") or [] if g.get("gap_id")}
    out = []
    for r in (record or {}).get("recommendations") or []:
        gap = gaps.get(r.get("gap_id"))
        if gap is None:
            continue
        competitor = (gap.get("detail") or {}).get("competitor_id")
        if (cards.get(f"{r['action']}|{competitor or ''}") or {}).get("column") not in CLOSED_COLUMNS:
            out.append({**r, "competitor_id": competitor})
    return sorted(out, key=lambda r: -(r.get("priority") or 0.0)), gaps


def _source_page(brand_key: str, tried: set[str]) -> dict | None:
    checks = source_store.load_all(brand_key)
    if not checks:
        return None
    page = next((p for p in checks[-1]["pages"] if p["gap_id"] and p["page_id"] not in tried), None)
    if page is None:
        return None
    keys = ("page_id", "url", "title", "gap_id", "recommendation_id", "influence", "ci95", "questions_cited", "question_count")
    return {**{k: page[k] for k in keys}, "data_origin": checks[-1]["data_origin"]}


def weekly_brief(brand_key: str, jobs: list[dict], now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    records = store.load_snapshots(brand_key)
    latest = None
    if records:
        r = records[-1]
        latest = {
            "run_id": r.get("run_id"),
            "completed_at": r.get("collection_completed_at") or r.get("collected_at"),
            "admissible": (r.get("admission") or {}).get("admissible", True),
        }
    runs = [r for r in impact_ledger._runs(brand_key) if r["admissible"] and r["completed_at"]]
    if latest and runs and runs[-1]["run_id"] == latest["run_id"]:
        # Practice answers and real ones have different AIs, so they never match each other.
        base = comparison_base(runs)
    else:
        base = None
    comparison = None
    if base is not None:
        m = match(base["cells"], runs[-1]["cells"], SELF_ENTITY_ID, seed_basis=f"brief|{base['run_id']}|{runs[-1]['run_id']}")
        keys = ("verdict", "delta", "ci95", "mde", "vi_before", "vi_after", "questions", "overlap")
        comparison = {**{k: m[k] for k in keys}, "from_at": base["completed_at"], "to_at": runs[-1]["completed_at"]}

    tests = experiments.load(brand_key, now)
    recommendations, gaps = _open_recommendations(records[-1] if records else None, board.load_board(brand_key)["cards"])
    tried = {e["page"]["page_id"] for e in tests if e["page"]}
    runs_asked = [j for j in jobs if j.get("kind", "analysis") == "analysis"]
    last_job = max(runs_asked, key=lambda j: j["created_at"], default=None)
    failed_at = None
    if last_job and last_job["status"] in ("failed", "interrupted"):
        at = datetime.fromtimestamp(last_job["created_at"], UTC).isoformat()
        if latest is None or at > latest["completed_at"]:
            failed_at = at
    return {
        "brand_key": brand_key,
        "generated_at": now.isoformat(),
        "run_id": latest and latest["run_id"],
        "data_origin": records[-1].get("data_origin") if records else None,
        **build_brief(
            now=now, latest=latest, comparison=comparison, experiments=tests, recommendations=recommendations, gaps=gaps,
            source_page=_source_page(brand_key, tried), failed_check_at=failed_at, schedule=schedules.get_schedule(brand_key),
        ),
    }
