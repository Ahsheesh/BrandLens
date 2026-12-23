"""Planned experiments: storage and the I/O around `app.analysis.experiment` (METRICS_v2 §13).

Experiments are events in the impact ledger's append-only log (`impact_ledger.load_events`), so they
exist in both storage modes, are imported and are removed with the brand:

    {"type": "experiment_locked", "experiment_id", "plan": {...}}
    {"type": "experiment_fixed" | "experiment_fix_undone" | "experiment_stopped", "experiment_id", "at"}
    {"type": "experiment_decided", "experiment_id", "at", "result": {...}}

A locked plan is never edited, only stopped. Two surfaces, never mixed: "answers" uses the brand's
normal runs (its Visibility Index), "web" uses source checks (web search on), a separate number.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from app.analysis import experiment as method
from app.analysis.visibility import MetricConfig, question_key
from app.brands.registry import SELF_ENTITY_ID, BrandConfig, get_brand
from app.tracking import impact_ledger, store
from app.tracking.check_store import source_store

ANSWERS, WEB = "answers", "web"
DEFAULT_CHECK_EVERY_DAYS = 7
DEFAULT_WAIT_DAYS = 14
SCHEDULE_DAYS = {"daily": 1, "weekly": 7}


class CannotPlan(ValueError):
    """`code` is a stable reason the UI words itself; the message is the English fallback."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


# --- the checks an experiment can count


def _checks(brand_key: str, surface: str) -> list[dict]:
    if surface == ANSWERS:
        return [
            {"id": r["run_id"], "started_at": r["started_at"], "completed_at": r["completed_at"], "usable": r["admissible"],
             "samples": r["samples"], "cells": r["cells"]}
            for r in impact_ledger._runs(brand_key)
        ]
    from app.tracking.snapshot import MIN_QUERY_COVERAGE, MIN_SAMPLE_COMPLETENESS

    out = []
    for c in source_store.load_all(brand_key):
        n = c["counts"]
        usable = (
            n["questions_answered"] >= MIN_QUERY_COVERAGE * n["questions_asked"]
            and n["answers"] >= MIN_SAMPLE_COMPLETENESS * n["questions_asked"] * c["samples"]
        )
        out.append({"id": c["check_id"], "started_at": c["created_at"], "completed_at": c["completed_at"],
                    "usable": usable, "samples": c["samples"], "cells": c["cells"]})
    return out


# --- planning


def _find_recommendation(brand_key: str, surface: str, recommendation_id: str) -> tuple[dict, dict, dict]:
    """(recommendation, its gap, the run or source check it is from)."""
    if surface == ANSWERS:
        records = store.load_snapshots(brand_key)[-1:]
    else:
        records = source_store.load_all(brand_key)[::-1]
    for record in records:
        for rec in record.get("recommendations") or []:
            if rec.get("recommendation_id") == recommendation_id:
                gap = next((g for g in record.get("gaps") or [] if g.get("gap_id") == rec["gap_id"]), None)
                if gap is not None:
                    return rec, gap, record
    raise CannotPlan("unknown_recommendation", "This suggestion is not in the latest check any more")


def _gap_questions(brand_key: str, surface: str, gap: dict, record: dict, cells: Sequence[dict]) -> set[str]:
    """The questions a gap is about."""
    from app.analysis.matching import in_scope
    from app.analysis.types import Gap
    from app.recommendation.opportunity import scope_of

    if surface == WEB:
        answers = source_store.load_answers(brand_key, record["check_id"]) or []
        refs = set(gap.get("evidence_refs") or ())
        return {question_key(a["query_text"]) for a in answers if a["observation_id"] in refs}
    scope = scope_of(Gap(gap["gap_type"], (), dict(gap.get("detail") or {})))
    return {c["q"] for c in cells if in_scope(c, scope)}


def _schedule_days(brand_key: str) -> int:
    from app.orchestration import schedules

    record = schedules.get_schedule(brand_key)
    return SCHEDULE_DAYS[record["cadence"]] if record and record["enabled"] else DEFAULT_CHECK_EVERY_DAYS


def draft(
    brand_key: str,
    *,
    surface: str,
    recommendation_id: str,
    targets: Sequence[str] | None = None,
    baseline_checks: int = 3,
    followup_checks: int = 3,
    wait_days: int | None = None,
    check_every_days: int = DEFAULT_CHECK_EVERY_DAYS,
    now: datetime | None = None,
) -> dict[str, Any]:
    """A complete plan, not saved. CannotPlan with a reason when this fix can't be tested."""
    from app.collection.registry import OFFLINE_PROVIDER_IDS
    from app.collection.sources.web_search import DEMO
    from app.orchestration import quota
    from app.querysets import custom
    from app.recommendation.opportunity import question_opportunity

    now = now or datetime.now(UTC)
    brand = get_brand(brand_key)
    rec, gap, record = _find_recommendation(brand_key, surface, recommendation_id)
    usable = [c for c in _checks(brand_key, surface) if c["usable"]]
    if surface == WEB:
        usable = [c for c in usable if {x["provider"] for x in c["cells"]} == {record["provider_id"]}]
    if not usable:
        raise CannotPlan("no_complete_check", "Run one complete check first")
    latest = usable[-1]
    providers = sorted({c["provider"] for c in latest["cells"]})

    asked = {question_key(q.text): q for q in custom.build_query_set(brand)[1]}
    in_latest = {c["q"] for c in latest["cells"] if SELF_ENTITY_ID in c["e"]}
    eligible = sorted(set(asked) & in_latest)
    about = _gap_questions(brand_key, surface, gap, record, latest["cells"]) & set(eligible)
    competitor = (gap.get("detail") or {}).get("competitor_id")
    rivals = [competitor] if competitor else sorted(brand.competitor_ids())
    gains = question_opportunity(latest["cells"], SELF_ENTITY_ID, rivals)
    proposal = method.propose_questions(eligible, about, gains)
    if proposal is None:
        raise CannotPlan(
            "too_few_questions",
            f"A test needs at least {method.MIN_TARGETS + method.MIN_COMPARISON} questions that are asked now and were "
            f"in the latest check; this brand has {len(eligible)}",
        )
    chosen, comparison = proposal
    if targets is not None:
        chosen = sorted(set(targets))
        if not set(chosen) <= set(eligible):
            raise CannotPlan("unknown_question", "A chosen question is not one the latest check asked")
        comparison = [q for q in eligible if q not in chosen]
        if len(chosen) < method.MIN_TARGETS:
            raise CannotPlan("too_few_targets", f"Choose at least {method.MIN_TARGETS} questions this fix should help")
        if len(comparison) < method.MIN_COMPARISON:
            raise CannotPlan("too_few_comparison", f"Leave at least {method.MIN_COMPARISON} questions to compare with")

    samples = int(latest["samples"] or 1)
    if surface == ANSWERS:
        check_every_days = _schedule_days(brand_key)
        per_check = quota.requests_per_provider(brand, samples) * len(providers)
    else:
        per_check = len(asked) * samples
    live = not set(providers) <= {*OFFLINE_PROVIDER_IDS, DEMO}
    if wait_days is None:
        wait_days = DEFAULT_WAIT_DAYS if live else 0  # made-up answers have no lag to wait for
    detail = gap.get("detail") or {}
    return {
        "surface": surface,
        "action": rec["action"],
        "competitor_id": competitor,
        "suggestion_key": f"{rec['action']}|{competitor or ''}" if surface == ANSWERS else f"page|{detail.get('page_id')}",
        "recommendation_id": recommendation_id,
        "gap_id": rec["gap_id"],
        "page": {"page_id": detail.get("page_id"), "url": detail.get("url")} if surface == WEB else None,
        "found_by": record.get("run_id") or record.get("check_id"),
        "targets": chosen,
        "comparison": comparison,
        "questions": [
            {"key": q, "text": asked[q].text, "intent_type": asked[q].intent_type, "in_gap": q in about, "target": q in set(chosen)}
            for q in eligible
        ],
        "providers": providers,
        "model_versions": sorted({c["model"] for c in latest["cells"]}),
        "live": live,
        "samples": samples,
        "baseline_checks": baseline_checks,
        "followup_checks": followup_checks,
        "wait_days": wait_days,
        "check_every_days": check_every_days,
        # One spare interval, so a missed or incomplete check doesn't end the test early.
        "followup_days": (followup_checks + 1) * check_every_days,
        "planned_mde": method.planned_mde(
            [c["cells"] for c in usable], chosen, providers, baseline_checks, followup_checks
        ),
        "opportunity_vi": round(sum(gains.get(q, 0.0) for q in chosen), 6),
        "requests": per_check * (baseline_checks + followup_checks),
        "metric_config_hash": MetricConfig().config_hash(),
        "method_version": method.METHOD_VERSION,
        "drafted_at": now.isoformat(),
    }


def lock(brand_key: str, *, now: datetime | None = None, **choices: Any) -> dict[str, Any]:
    """Save the plan. From here only its fix, its stop and its decision are added."""
    now = now or datetime.now(UTC)
    with impact_ledger._LOCK:
        plan = draft(brand_key, now=now, **choices)
        mine = set(plan["targets"])
        for e in load(brand_key, now):
            if e["state"]["phase"] not in method.ACTIVE_PHASES or e["surface"] != plan["surface"]:
                continue
            theirs = set(e["targets"])
            if mine & (theirs | set(e["comparison"])) or theirs & set(plan["comparison"]):
                raise CannotPlan("already_testing", "Another experiment is using these questions. Finish or stop it first")
        if plan["surface"] == ANSWERS:
            from app.tracking import board

            card = board.load_board(brand_key)["cards"].get(plan["suggestion_key"]) or {}
            if card.get("column") == "done":
                raise CannotPlan("already_done", "This suggestion is already done, so there is no 'before' left to measure")
        plan["locked_at"] = now.isoformat()
        plan["plan_hash"] = hashlib.sha256(json.dumps(plan, sort_keys=True).encode()).hexdigest()
        plan["experiment_id"] = "exp-" + hashlib.sha256(f"{brand_key}|{plan['plan_hash']}".encode()).hexdigest()[:10]
        impact_ledger._append(
            brand_key, {"type": "experiment_locked", "experiment_id": plan["experiment_id"], "at": plan["locked_at"], "plan": plan}
        )
    return get(brand_key, plan["experiment_id"], now)


# --- reading


def _fold(events: Sequence[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for e in events:
        kind, eid = e.get("type"), e.get("experiment_id")
        if kind == "experiment_locked":
            out[eid] = {"plan": e["plan"], "fixes": [], "stopped_at": None, "result": None}
        elif eid not in out:
            continue
        elif kind == "experiment_fixed":
            out[eid]["fixes"].append({"done_at": e["at"], "undone_at": None})
        elif kind == "experiment_fix_undone" and out[eid]["fixes"]:
            out[eid]["fixes"][-1]["undone_at"] = e["at"]
        elif kind == "experiment_stopped":
            out[eid]["stopped_at"] = e["at"]
        elif kind == "experiment_decided":
            out[eid]["result"] = e["result"]
    return out


def of_entries(events: Sequence[dict], entries: Sequence[dict]) -> dict[str, str]:
    """{ledger id: experiment id} for the ledger entries that are an experiment's own fix."""
    ended = {e["experiment_id"]: e["at"] for e in events if e.get("type") == "experiment_decided"}
    out = {}
    for eid, x in _fold(events).items():
        if x["stopped_at"] or x["plan"]["surface"] != ANSWERS:
            continue
        for e in entries:
            if (
                e["suggestion_key"] == x["plan"]["suggestion_key"]
                and x["plan"]["locked_at"] <= e["done_at"] <= ended.get(eid, e["done_at"])
            ):
                out[e["ledger_id"]] = eid
    return out


def _other_actions(events: Sequence[dict], folded: dict[str, dict], own: dict) -> list[dict]:
    """The brand's other finished fixes: ledger entries, and fixes of other experiments. The same
    card's own entry is this experiment's fix, not another one."""
    ledger = [
        {"id": e["ledger_id"], "done_at": e["done_at"], "scopes": e.get("scopes") or []}
        for e in events if e.get("type") == "action_done" and e.get("suggestion_key") != own["suggestion_key"]
    ]
    others = [
        {"id": eid, "done_at": f["done_at"], "scopes": [{"questions": x["plan"]["targets"]}]}
        for eid, x in folded.items() if eid != own["experiment_id"] and x["plan"]["suggestion_key"] != own["suggestion_key"]
        # An experiment on the board also has a ledger entry, which is already counted above.
        and x["plan"]["surface"] == WEB
        for f in x["fixes"]
    ]
    return ledger + others


def _asked_now(brand: BrandConfig) -> set[str]:
    from app.querysets import custom

    return {question_key(q.text) for q in custom.build_query_set(brand)[1]}


def load(brand_key: str, now: datetime | None = None) -> list[dict]:
    """Every experiment, oldest first: its plan plus `state`. A result is stored the first time it
    is seen and read back from then on, so it can't change when the setup does."""
    events = impact_ledger.load_events(brand_key)
    folded = _fold(events)
    if not folded:
        return []
    now = now or datetime.now(UTC)
    try:
        brand: BrandConfig | None = get_brand(brand_key)
    except KeyError:
        brand = None
    asked = _asked_now(brand) if brand else set()
    checks: dict[str, list[dict]] = {}
    out = []
    for eid, x in folded.items():
        plan = x["plan"]
        surface = plan["surface"]
        if surface not in checks:
            checks[surface] = _checks(brand_key, surface)
        state = method.evaluate(
            plan, checks[surface], x["fixes"], now, stopped_at=x["stopped_at"],
            other_actions=_other_actions(events, folded, plan),
            competitor_ids=brand.competitor_ids() if brand else (),
        )
        if x["result"] is not None:
            state = {**state, "phase": method.DECIDED, "reason": None, "result": x["result"]}
        elif state["phase"] == method.DECIDED:
            _store_result(brand_key, eid, state["result"], now)
        missing = len({*plan["targets"], *plan["comparison"]} - asked) if state["phase"] in method.ACTIVE_PHASES else 0
        out.append({**plan, "stopped_at": x["stopped_at"], "questions_missing": missing, "state": state})
    return out


def _store_result(brand_key: str, experiment_id: str, result: dict, now: datetime) -> None:
    with impact_ledger._LOCK:
        if _fold(impact_ledger.load_events(brand_key))[experiment_id]["result"] is None:
            impact_ledger._append(
                brand_key, {"type": "experiment_decided", "experiment_id": experiment_id, "at": now.isoformat(), "result": result}
            )


def get(brand_key: str, experiment_id: str, now: datetime | None = None) -> dict:
    """KeyError when there is no such experiment."""
    found = next((e for e in load(brand_key, now) if e["experiment_id"] == experiment_id), None)
    if found is None:
        raise KeyError(experiment_id)
    return found


def is_active(experiment: dict) -> bool:
    return experiment["state"]["phase"] in method.ACTIVE_PHASES


# --- what happens to a running experiment


def _event(brand_key: str, experiment_id: str, kind: str, now: datetime) -> None:
    impact_ledger._append(brand_key, {"type": kind, "experiment_id": experiment_id, "at": now.isoformat()})


def record_fix(brand_key: str, experiment_id: str, now: datetime | None = None) -> dict:
    """The owner made the fix. For a board suggestion this moves its card to done, which records it
    (`on_card_change`); a cited page has no card."""
    now = now or datetime.now(UTC)
    e = get(brand_key, experiment_id, now)
    if e["state"]["phase"] not in (method.BASELINE, method.READY):
        raise ValueError("This experiment is not waiting for a fix")
    if not e["state"]["baseline_ids"]:
        raise ValueError("Wait for at least one check before making the fix: there is nothing to compare with yet")
    if e["surface"] == ANSWERS:
        from app.tracking import board

        def move(cards: dict) -> dict:
            card = cards.get(e["suggestion_key"]) or {"order": 0}
            return {**cards, e["suggestion_key"]: {**card, "column": "done", "updated_at": now.isoformat()}}

        board.update_board(brand_key, move)
    else:
        with impact_ledger._LOCK:
            _event(brand_key, experiment_id, "experiment_fixed", now)
    return get(brand_key, experiment_id)


def stop(brand_key: str, experiment_id: str, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    if not is_active(get(brand_key, experiment_id, now)):
        raise ValueError("This experiment has already ended")
    with impact_ledger._LOCK:
        _event(brand_key, experiment_id, "experiment_stopped", now)
    return get(brand_key, experiment_id, now)


def on_card_change(brand_key: str, finished: set[str], reopened: set[str]) -> None:
    """Board cards entered or left "done" (called by the impact ledger's board hook)."""
    now = datetime.now(UTC)
    for e in load(brand_key, now):
        if e["surface"] != ANSWERS or not is_active(e):
            continue
        if e["suggestion_key"] in finished and e["state"]["done_at"] is None:
            _event(brand_key, e["experiment_id"], "experiment_fixed", now)
        elif e["suggestion_key"] in reopened and e["state"]["done_at"] is not None:
            _event(brand_key, e["experiment_id"], "experiment_fix_undone", now)


def outcomes(brand_key: str) -> list[dict]:
    """Decided experiments on real answers, as evidence for the uptake priors."""
    current = MetricConfig().config_hash()
    settled = impact_ledger.VERDICTS
    return [
        {"action": e["action"], "opportunity_vi": e["opportunity_vi"], "measured_delta": e["state"]["result"]["measured_overall"]}
        for e in load(brand_key)
        if e["surface"] == ANSWERS and e["live"] and e["state"]["phase"] == method.DECIDED
        and e["state"]["result"]["verdict"] in settled and e["metric_config_hash"] == current
    ]


def due_web_check(brand_key: str, now: datetime) -> dict | None:
    """The web experiment that needs a source check now, if any. They are asked every
    `check_every_days` while a baseline or follow-up check is still missing."""
    for e in load(brand_key, now):
        s = e["state"]
        if e["surface"] != WEB or s["phase"] not in (method.BASELINE, method.FOLLOWUP):
            continue
        ids = set(s["followup_ids"] if s["phase"] == method.FOLLOWUP else s["baseline_ids"])
        last = max((c["completed_at"] for c in _checks(brand_key, WEB) if c["id"] in ids), default=None)
        if last is None or datetime.fromisoformat(last) + timedelta(days=e["check_every_days"]) <= now:
            return e
    return None


def practice_lift(brand_key: str, surface: str) -> dict | None:
    """For the made-up AIs only: a running practice experiment whose fix is done, so its demo has
    something to find on the target questions and nothing on the others."""
    for e in load(brand_key):
        if e["surface"] == surface and not e["live"] and is_active(e):
            done = e["state"]["done_at"] is not None
            return {"targets": frozenset(e["targets"]) if done else frozenset(), "page": e["page"], "since": e["locked_at"]}
    return None
