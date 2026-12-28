"""HTTP API — `uvicorn app.interface.main:app` (docs/CONTRACT.md §7)."""

from __future__ import annotations

import contextlib
import hmac
import logging
import os
import re
from collections.abc import Iterator
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

from app import db, paths
from app.brands import registry as brands_registry
from app.collection import registry as provider_registry
from app.interface.limits import BodyLimit
from app.interface.jobs import JobManager, JobNotRunning, UnknownProvider
from app.interface.schemas import (
    AccountChoiceOut,
    AccountChooseRequest,
    AccountStatusOut,
    AccountTestResponse,
    BoardState,
    BrandDeleteResponse,
    BrandFacts,
    BrandFactsIn,
    BrandProfile,
    BrandSummary,
    BriefOut,
    CampaignDeleteResponse,
    CampaignOut,
    ChannelStatusOut,
    CompareResponse,
    CreateBrandRequest,
    CreateCampaignRequest,
    CreateCampaignResponse,
    DeliverablePatch,
    ExperimentOut,
    ExperimentPlan,
    ExperimentRequest,
    HealthResponse,
    ImpactResponse,
    Job,
    LanguageAnswerOut,
    LanguageCheckRequest,
    LanguageGapResponse,
    LanguageSetupOut,
    LanguageSetupRequest,
    ManualAccountRequest,
    OAuthStartRequest,
    OAuthStartResponse,
    ObservationsResponse,
    PreflightOut,
    ProviderInfoOut,
    ProviderUsageOut,
    PublishRequest,
    QuestionSet,
    RegenerateImageRequest,
    RivalChoice,
    RivalsResponse,
    RunCallsResponse,
    RunRequest,
    SaveQuestionsRequest,
    ScheduleDeleteResponse,
    ScheduleOut,
    ScheduleRequest,
    SkipRequest,
    Snapshot,
    SourceAnswerOut,
    SourceCheckRequest,
    SourceMapResponse,
    SourceServiceOut,
    TranslationDraftOut,
    TrendVerdict,
    TruthCheckResponse,
    UpdateBrandRequest,
    VariantPatch,
    WebsiteCheckRequest,
    WebsiteResponse,
)
from app.interface.snapshots import (
    normalize_snapshot,
    trend_verdict,
    with_metrics_v2,
    with_trend_verdict,
)
from app.orchestration import quota, schedules
from app.orchestration.scheduler import Scheduler
from app.tracking import rescore, store
from app.tracking.check_store import language_store, source_store, website_store

DESCRIPTION = """
Measures how visible a brand is inside AI assistants (Gemini, GPT, Claude, Llama via Groq/OpenRouter,
local Ollama models, ...) and turns that into traceable, prioritised recommendations.

**How a run works**

1. A brand's setup (category, cities, audiences, competitors) is expanded into a frozen, content-hashed
   query set. Only the **unprompted** queries (the ones that don't name the brand) are used for scoring.
2. Each query is sent to every selected provider several times (sampling), with retry/backoff; a failing
   provider marks the run *partial* instead of killing it.
3. Brand and competitor mentions are detected deterministically and placed in each answer's list of
   options; a pure scorer computes the 0-100 **Visibility Index** (metrics v2: unconditional, position-
   weighted, with a seeded cluster-bootstrap CI, market position, question reach and head-to-head) and
   the legacy v1 **composite** (Coverage, Prominence, Share of Voice). See docs/METRICS_v2.md.
4. Deterministic gap detection finds where the brand is missing or outranked, and every
   recommendation is linked to the `gap_id` that justifies it.

**Bring your own model**: provider keys are read only from server env vars and are never returned by
this API. `synthetic` and `replay` providers let the platform run fully offline.

Typical flow: `GET /brands` → `POST /brands/{brand_key}/runs` → poll `GET /jobs/{job_id}` →
`GET /brands/{brand_key}/snapshots/latest`.
"""

TAGS = [
    {"name": "meta", "description": "Service health."},
    {"name": "providers", "description": "LLM providers available to this server (keys are never exposed)."},
    {"name": "brands", "description": "Pilot and user-created brands."},
    {
        "name": "questions",
        "description": "The questions each AI model is asked for a brand. Customers can review, disable and add "
        "questions; ones that name the brand are asked but not scored.",
    },
    {"name": "truth", "description": "Truth Check: AI answers compared with facts the owner confirmed."},
    {"name": "rivals", "description": "Rival discovery: businesses the answers list that the brand doesn't track."},
    {"name": "snapshots", "description": "Scored visibility snapshots, one per completed run."},
    {"name": "runs", "description": "Start a tracking run in the background and follow its progress."},
    {
        "name": "source map",
        "description": "Which web pages AI answers cite, and which of them name a competitor but not the brand. Asked "
        "with web search on, so it is a separate measurement: it never changes the Visibility Index.",
    },
    {
        "name": "board",
        "description": "The recommendation board (PRD §11.4): which column each suggestion sits in "
        "(suggested, saved for later, in progress, done, rejected).",
    },
    {
        "name": "campaigns",
        "description": "Campaign Studio (PRD §11.5, AC-10): turn a recommendation into channel-ready copy and "
        "images, edit, approve, then publish or export. Approve / publish / delete need the `X-Admin-Token` "
        "header when the server sets ADMIN_TOKEN; without ADMIN_TOKEN only the sandbox, export and WhatsApp "
        "channels can be used. Every publish attempt, including refused ones, is logged.",
    },
    {
        "name": "experiments",
        "description": "Planned before/after tests of one fix: questions, checks and decision date are locked first.",
    },
    {"name": "brief", "description": "The weekly brief: what changed, what is wrong, the one thing to do next."},
    {
        "name": "accounts",
        "description": "Per-brand connected social accounts (Details → Connected accounts): OAuth Connect buttons "
        "with a manual-token fallback. Tokens are stored encrypted (SECRET_KEY) and never returned. Changing "
        "an account needs X-Admin-Token when ADMIN_TOKEN is set. A brand without its own account falls back "
        "to the server's .env credentials.",
    },
]


@contextlib.asynccontextmanager
async def _lifespan(_app: FastAPI):
    """Background work starts when the server starts serving, never on import."""
    jobs.resume_queued()
    scheduler.start()
    yield
    scheduler.stop()


app = FastAPI(
    lifespan=_lifespan,
    title="AI Visibility & Brand Intelligence API",
    version="0.1.0",
    description=DESCRIPTION,
    openapi_tags=TAGS,
)

# Always-allowed local dev origins (Vite dev server / docker-compose's nginx).
_LOCAL_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:8080",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:8080",
]


def parse_cors_origins(raw: str | None) -> list[str]:
    """Parse `CORS_ORIGINS` ("https://a.com, https://b.com,,") into exact origins.

    Pure/deterministic: trims whitespace around each entry and drops empty ones
    (from blank input, stray commas, or a trailing comma). `None`/"" -> [].
    """
    if not raw:
        return []
    origins: list[str] = []
    for part in raw.split(","):
        origin = part.strip()
        if origin and origin not in origins:
            origins.append(origin)
    return origins


def parse_cors_origin_regex(raw: str | None) -> str | None:
    """Parse `CORS_ORIGIN_REGEX` (e.g. r"https://.*\\.vercel\\.app" for preview
    deploys) into the pattern CORSMiddleware expects, or None when unset/blank."""
    if raw is None:
        return None
    pattern = raw.strip()
    return pattern or None



@app.exception_handler(RequestValidationError)
def _invalid_request(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's 422 without the `input` it echoes, which may be a token or a password."""
    errors = [{k: v for k, v in e.items() if k in ("type", "loc", "msg")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.exception_handler(paths.DamagedFileError)
def _damaged_file(_request: Request, exc: RuntimeError) -> JSONResponse:
    """A saved file is unreadable, so the change was refused instead of overwriting the file."""
    return JSONResponse(status_code=500, content={"detail": str(exc)})


app.add_middleware(BodyLimit)  # added first, so CORS headers go on its refusals too
app.add_middleware(
    CORSMiddleware,
    allow_origins=_LOCAL_CORS_ORIGINS + parse_cors_origins(os.environ.get("CORS_ORIGINS")),
    allow_origin_regex=parse_cors_origin_regex(os.environ.get("CORS_ORIGIN_REGEX")),
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _run_fn():
    # Imported lazily: the pipeline pulls in providers/HTTP clients that the read-only
    # endpoints don't need.
    from app.pipeline.runner import run_pipeline

    return run_pipeline


jobs = JobManager(_run_fn)
jobs.recover_from_restart()  # reload saved jobs; ones cut off by the restart become "interrupted"


def _finish_run(brand_key: str, run_id: str) -> dict | None:
    from app.pipeline.runner import finish_interrupted_run

    return finish_interrupted_run(brand_key, run_id)


def _has_setup(brand_key: str) -> bool:
    try:
        brands_registry.get_brand(brand_key)
    except KeyError:
        return False
    return True


def _queue_source_check(brand_key: str, provider_id: str, samples: int) -> dict[str, Any]:
    """ValueError with the reason when it can't start now."""
    from app.pipeline import source_check

    reason = source_check.why_not(brands_registry.get_brand(brand_key), provider_id, samples)
    if reason:
        raise ValueError(reason)

    def task(on_progress: Any) -> dict[str, Any]:
        check = source_check.run_source_check(brand_key, provider_id=provider_id, samples=samples, on_progress=on_progress)
        return {"message": f"Source check done: {len(check['pages'])} pages cited"}

    return jobs.submit_task(brand_key, kind="source_check", fn=task, message="Queued: source check")


scheduler = Scheduler(jobs, _finish_run, _has_setup, _queue_source_check)


# --------------------------------------------------------------------------- helpers


def _brand_summary(cfg: Any, data_keys: set[str]) -> BrandSummary:
    return BrandSummary(
        brand_key=cfg.brand_key,
        brand=cfg.params.brand,
        has_data=cfg.brand_key in data_keys,
        is_pilot=bool(cfg.is_pilot),
        question_count=_question_sets().get_questions(cfg)["scored_count"],
    )


def _normalized_snapshots(brand_key: str) -> list[dict[str, Any]]:
    """Light history (no raw observations are read) — see app.tracking.store — with each run's
    metrics v2 attached (computed at run time, or rescored once from its stored answers)."""
    records = rescore.attach_metrics(brand_key, store.load_snapshots(brand_key))
    return [normalize_snapshot(r) for r in records]


def _served_history(brand_key: str) -> list[dict[str, Any]]:
    """What the snapshot routes return: v1 trend verdict + v2 fields on the newest run."""
    history = with_metrics_v2(with_trend_verdict(_normalized_snapshots(brand_key)))
    # A rival tracked after a run is in that run's rescored metrics but not in its stored names.
    try:
        current = brands_registry.get_brand(brand_key).entity_names()
    except KeyError:  # only stored snapshots, no setup
        current = {}
    for snap in history:
        for entity_id in (snap.get("metrics_v2") or {}).get("entities") or {}:
            if entity_id in current:
                snap["entities"].setdefault(entity_id, current[entity_id])
    return history


def _warn_legacy_snapshot_layout() -> None:
    """One line at startup if any history still inlines raw observations (pre-split
    layout). Such data still works, just slower; the fix is a one-time command."""
    try:
        legacy = store.legacy_inline_brands()
    except OSError:
        return
    if legacy:
        logging.getLogger("app.tracking").warning(
            "Snapshot history for %s uses the old inline-observations layout; run "
            "`uv run python scripts/migrate_split_observations.py` (backend/) to split it.",
            ", ".join(legacy),
        )


_warn_legacy_snapshot_layout()


ADMIN_HEADER_DOC = "Must equal the server's ADMIN_TOKEN (when one is set)"


# --------------------------------------------------------------------------- meta


@app.get("/health", tags=["meta"], response_model=HealthResponse)
def health(response: Response) -> dict[str, Any]:
    """503 with `status: "error"` when storage can't be used. `admin_locked`: an ADMIN_TOKEN is set, so actions that cost money or destroy data need the
    X-Admin-Token header (the UI asks for it up front instead of after a 401)."""
    works = db.works() if db.enabled() else paths.writable()
    if not works:
        response.status_code = 503
    return {
        "status": "ok" if works else "error",
        "storage": "postgresql" if db.enabled() else "files",
        "admin_locked": _admin_token() is not None,
    }


@app.get("/providers/usage", tags=["providers"], response_model=list[ProviderUsageOut])
def provider_usage() -> list[dict[str, Any]]:
    """Requests, failures, tokens, list-price cost and today's use per AI provider (AC-11), with each
    provider's published free-tier cap. Counted from the request log, so retries, cancelled runs and
    campaign drafting are included; runs older than the log count one request per answer. Providers
    expose no live "remaining" balance, so `calls_today` vs the cap is an estimate, and `cost_usd` is
    what the tokens cost at list price, not a bill."""
    from datetime import UTC, datetime

    from app.collection import trace
    from app.collection.usage import summarize
    from app.orchestration.quota import daily_request_limit

    snaps = (snap for key in sorted(store.brand_keys_with_data()) for snap in store.load_snapshots(key))
    rows = summarize(snaps, today=datetime.now(UTC).date(), calls=trace.load())
    for pid, row in rows.items():
        if row["free_tier"]:
            row["free_tier"]["requests_per_day"] = daily_request_limit(pid)
    return [{**row, "label": provider_registry.provider_label(pid)} for pid, row in sorted(rows.items())]


# --------------------------------------------------------------------------- demo lock
#
# With ADMIN_TOKEN set (the public demo), anyone can browse and run practice checks, but the
# actions below need the token: they spend API credit or destroy data shared by every visitor.
# Without ADMIN_TOKEN (a local single-user install) they stay open, as before.


def _admin_if(needed: bool, header: str | None) -> None:
    if needed:
        _require_admin(header)


def _uses_live_ai(spec: str) -> bool:
    """True when the resolved providers include a real (paid or quota-limited) model."""
    from app.tracking.snapshot import OFFLINE_PROVIDERS

    return any(pid not in OFFLINE_PROVIDERS for pid in provider_registry.resolve_provider_ids(spec))


def _campaigns_use_hosted_ai() -> bool:
    """Campaign drafting calls Gemini/Groq for copy and Gemini/Cloudflare for images when keyed."""
    from app.config.settings import Settings
    from app.distribution.copywriter import resolve_copy_provider

    s = Settings()
    if resolve_copy_provider(s):
        return True
    chain = {n.strip().lower() for n in (s.image_providers or "").split(",")}
    return ("gemini" in chain and bool(s.gemini_api_key)) or (
        "cloudflare" in chain and bool(s.cloudflare_account_id and s.cloudflare_api_token)
    )


# --------------------------------------------------------------------------- providers


@app.get("/providers", tags=["providers"], response_model=list[ProviderInfoOut])
def list_providers() -> list[dict[str, Any]]:
    """Every supported provider, whether it is configured on this server, and the model it will use."""
    return [asdict(p) for p in provider_registry.available_providers()]


# --------------------------------------------------------------------------- brands


@app.get("/brands", tags=["brands"], response_model=list[BrandSummary])
def list_brands() -> list[BrandSummary]:
    """Pilot + user-created brands, plus any brand that only has stored (legacy) snapshots."""
    data_keys = store.brand_keys_with_data()
    summaries = [_brand_summary(cfg, data_keys) for cfg in brands_registry.list_brands()]
    known = {s.brand_key for s in summaries}
    for key in sorted(data_keys - known):
        records = store.load_snapshots(key)
        name = (records[-1].get("brand") if records else None) or key
        summaries.append(BrandSummary(brand_key=key, brand=name, has_data=True, is_pilot=False))
    return summaries


@app.post("/brands", tags=["brands"], response_model=BrandSummary, status_code=status.HTTP_201_CREATED)
def create_brand(body: CreateBrandRequest) -> BrandSummary:
    """Create a brand from its setup (PRD §13.2). Returns 422 with the reason if the spec is invalid."""
    try:
        cfg = brands_registry.create_brand(body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _brand_summary(cfg, store.brand_keys_with_data())


@app.delete("/brands/{brand_key}", tags=["brands"], response_model=BrandDeleteResponse)
def delete_brand(
    brand_key: str, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Delete a user-created brand and all its stored runs/snapshots (and any saved custom
    question list). The built-in sample brands can't be deleted (403), nor one with a check or
    draft still going (409). Needs the admin token when one is set."""
    _require_admin(x_admin_token)
    if jobs.busy(brand_key):
        raise HTTPException(status_code=409, detail="Something is still running for this business. Stop it or let it finish first.")
    try:
        brands_registry.delete_brand(brand_key)
    except brands_registry.PilotBrandDeleteError as exc:
        raise HTTPException(status_code=403, detail=f"Sample brand '{exc}' cannot be deleted") from exc
    except KeyError:
        # Not a registered brand spec — fall back to a legacy data-only brand (PRD §9.2
        # note: stored snapshots with no surviving setup still count as "the user's data").
        if brand_key not in store.brand_keys_with_data():
            raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'") from None
        store.delete_brand_data(brand_key)
    jobs.forget(brand_key)
    return {"brand_key": brand_key, "deleted": True}


def _brand_profile(cfg: Any) -> dict[str, Any]:
    self_aliases = list(cfg.self_aliases)
    if self_aliases and self_aliases[0] == cfg.name:
        self_aliases = self_aliases[1:]  # the name itself isn't an "extra" alias
    return {
        "brand_key": cfg.brand_key,
        "brand": cfg.name,
        "is_pilot": bool(cfg.is_pilot),
        "category": cfg.params.category,
        "cities": list(cfg.params.cities),
        "competitors": list(cfg.params.competitors),
        "aliases": self_aliases,
        "audiences": list(cfg.params.audiences),
        "jobs_to_be_done": list(cfg.params.jobs_to_be_done),
    }


@app.get("/brands/{brand_key}", tags=["brands"], response_model=BrandProfile)
def get_brand_profile(brand_key: str) -> dict[str, Any]:
    """A brand's full saved setup (PRD §13.2): category, cities, competitors, aliases,
    audiences and jobs. Pilot brands return their built-in profile too. 404 for an unknown
    brand, including a "legacy" one that only has stored snapshots and no surviving setup."""
    return _brand_profile(_brand_or_404(brand_key))


@app.put("/brands/{brand_key}", tags=["brands"], response_model=BrandProfile)
def update_brand_profile(brand_key: str, body: UpdateBrandRequest) -> dict[str, Any]:
    """Edit a user-created brand's setup. Validated exactly like brand creation (422 with a
    plain-English reason if invalid). The sample (pilot) brands are read-only (403); an
    unknown brand 404s. `brand_key` never changes even if the display name does, so saved
    questions, snapshot history and the recommendation board all keep pointing at the same
    brand. Changing `competitors` or `aliases` starts a new trend baseline: the next run's
    comparability_key differs, so the trend chart won't silently mix pre- and post-edit
    scores (see `app.tracking.snapshot.comparability_key`)."""
    try:
        cfg = brands_registry.update_brand(brand_key, body.model_dump())
    except brands_registry.PilotBrandUpdateError as exc:
        raise HTTPException(status_code=403, detail=f"Sample brand '{exc}' cannot be edited") from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _brand_profile(cfg)


# --------------------------------------------------------------------------- questions


def _question_sets():
    # Imported lazily, like the pipeline: it pulls in the query generator and mention detector.
    from app.querysets import custom

    return custom


def _brand_or_404(brand_key: str) -> Any:
    try:
        return brands_registry.get_brand(brand_key)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'") from exc


@app.get("/brands/{brand_key}/questions", tags=["questions"], response_model=QuestionSet)
def get_questions(brand_key: str) -> dict[str, Any]:
    """The questions a run asks: the saved list, or the suggested template questions."""
    return _question_sets().get_questions(_brand_or_404(brand_key))


@app.put("/brands/{brand_key}/questions", tags=["questions"], response_model=QuestionSet)
def save_questions(
    brand_key: str,
    body: SaveQuestionsRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Replace the brand's question list. 422 with a plain-English reason if it is invalid.
    Changing the questions starts a new comparability baseline for the trend chart. A sample
    brand's questions are shared by every visitor, so editing them needs the admin token when set."""
    brand = _brand_or_404(brand_key)
    _admin_if(bool(brand.is_pilot), x_admin_token)
    try:
        return _question_sets().save_questions(brand, [q.model_dump() for q in body.questions])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.delete("/brands/{brand_key}/questions", tags=["questions"], response_model=QuestionSet)
def reset_questions(
    brand_key: str, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Go back to the suggested template questions (admin token for sample brands, when set)."""
    brand = _brand_or_404(brand_key)
    _admin_if(bool(brand.is_pilot), x_admin_token)
    return _question_sets().reset_questions(brand)


# --------------------------------------------------------------------------- Truth Check


def _facts_out(brand: Any) -> dict[str, Any]:
    from app.brands import facts

    questions = _question_sets().get_questions(brand)["fact_questions"]
    return {**facts.load(brand.brand_key), "brand_key": brand.brand_key, "fact_questions": questions}


def _run_answers(brand_key: str, run_id: str | None) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """One run's record and its answers: `run_id`, or the latest run. 404 for an unknown run id."""
    if run_id is None:
        history = store.load_snapshots(brand_key)
        if not history:
            return None, []
        run_id = normalize_snapshot(history[-1])["run_id"]
    record = store.get_snapshot(brand_key, run_id, include_raw=True)
    if record is None:
        raise HTTPException(status_code=404, detail=f"No snapshot '{run_id}' for brand '{brand_key}'")
    snap = normalize_snapshot(record, include_raw=True)
    return snap, snap["raw_observations"]


@app.get("/brands/{brand_key}/facts", tags=["truth"], response_model=BrandFacts)
def get_facts(brand_key: str) -> dict[str, Any]:
    """The facts the owner confirmed. Empty until they save some."""
    return _facts_out(_brand_or_404(brand_key))


@app.put("/brands/{brand_key}/facts", tags=["truth"], response_model=BrandFacts)
def save_facts(
    brand_key: str,
    body: BrandFactsIn,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Replace the confirmed facts. 422 with a plain-English reason if they are invalid. A sample
    brand is shared by every visitor, so its facts need the admin token when one is set."""
    from app.brands import facts

    brand = _brand_or_404(brand_key)
    _admin_if(bool(brand.is_pilot), x_admin_token)
    try:
        facts.save(brand_key, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _facts_out(brand)


@app.get("/brands/{brand_key}/truth-check", tags=["truth"], response_model=TruthCheckResponse)
def truth_check(brand_key: str, run: str | None = Query(default=None, description="Run id; default: latest")) -> dict[str, Any]:
    """What one run's stored answers get wrong about the business, against today's confirmed
    facts. Reads stored answers only; no AI is called."""
    from app.analysis.truth_check import check_run
    from app.brands import facts

    brand = _brand_or_404(brand_key)
    confirmed = facts.for_check(brand)
    snap, answers = _run_answers(brand_key, run)
    return {
        "brand_key": brand_key,
        "run_id": snap and snap["run_id"],
        "checked_at": snap and snap["collection_completed_at"],
        "data_origin": snap and snap["data_origin"],
        "confirmed": confirmed is not None,
        "by_name_answers": sum(1 for o in answers if o["scored"] is False),
        "facts": check_run(answers, confirmed, brand.alias_table(), brand.params.category) if confirmed else [],
    }


# --------------------------------------------------------------------------- rival discovery


@app.get("/brands/{brand_key}/rivals", tags=["rivals"], response_model=RivalsResponse)
def get_rivals(brand_key: str, run: str | None = Query(default=None, description="Run id; default: latest")) -> dict[str, Any]:
    """Businesses the run's scored answers list that the brand doesn't track yet: named in at least
    3 answers, across at least 2 questions. Reads stored answers only; no AI is called."""
    from app.analysis.rivals import discover_rivals
    from app.brands import rivals

    brand = _brand_or_404(brand_key)
    choices = rivals.load(brand_key)
    snap, answers = _run_answers(brand_key, run)
    found = discover_rivals(answers, brand.alias_table(), brand.params.category, dismissed=choices["dismissed"])
    return {
        **found,
        "brand_key": brand_key,
        "run_id": snap and snap["run_id"],
        "added": choices["tracked"],
        "dismissed": choices["dismissed"],
        "can_track": len(brand.competitors) < brands_registry.MAX_COMPETITORS,
    }


@app.post("/brands/{brand_key}/rivals", tags=["rivals"], response_model=RivalsResponse)
def choose_rival(
    brand_key: str,
    body: RivalChoice,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Track a suggested rival, dismiss it, or undo either. Tracking changes the competitor list, so
    past runs are rescored with it and the next run starts a new v1 baseline, like any edit of the
    list. Needs the admin token for a sample brand when one is set."""
    from app.brands import rivals

    brand = _brand_or_404(brand_key)
    _admin_if(bool(brand.is_pilot), x_admin_token)
    try:
        if body.choice == "track":
            brands_registry.track_rival(brand_key, body.name)
        elif body.choice == "dismiss":
            rivals.dismiss(brand_key, body.name)
        else:
            brands_registry.untrack_rival(brand_key, body.name)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return get_rivals(brand_key, run=None)


# --------------------------------------------------------------------------- snapshots


@app.get(
    "/brands/{brand_key}/snapshots/latest", tags=["snapshots"], response_model=Snapshot, response_model_exclude_unset=True
)
def latest_snapshot(brand_key: str) -> dict[str, Any]:
    """Most recent snapshot (without raw observations). 404 if the brand has no data yet."""
    snapshots = _served_history(brand_key)
    if not snapshots:
        raise HTTPException(status_code=404, detail=f"No snapshots for brand '{brand_key}'")
    # `trend_verdict` (AC-8) and `trend_verdict_v2` are additive: the history's verdict as of this run.
    return snapshots[-1]


@app.get(
    "/brands/{brand_key}/snapshots", tags=["snapshots"], response_model=list[Snapshot], response_model_exclude_unset=True
)
def list_snapshots(brand_key: str) -> list[dict[str, Any]]:
    """All snapshots, oldest first, without raw observations (for trend charts). The newest one
    also carries `trend_verdict` (AC-8, see `GET /brands/{brand_key}/trend`) and `trend_verdict_v2`."""
    return _served_history(brand_key)


@app.get("/brands/{brand_key}/trend", tags=["snapshots"], response_model=TrendVerdict)
def get_trend(brand_key: str) -> dict[str, Any]:
    """Is the score really moving? (PRD §11.6 / AC-8.) Uses only the latest comparable segment:
    2–3 runs compare the last two by CI overlap; 4+ runs use a Theil–Sen slope whose bootstrap CI
    must exclude 0 before a direction is claimed. `insufficient_data` when there are < 2 runs."""
    return trend_verdict(_normalized_snapshots(brand_key))


@app.get(
    "/brands/{brand_key}/runs",
    tags=["snapshots"],
    include_in_schema=False,
    response_model=list[Snapshot],
    response_model_exclude_unset=True,
)
def list_runs_alias(brand_key: str) -> list[dict[str, Any]]:
    # Alias kept for frontend/src/api/client.ts `getRuns`.
    return _served_history(brand_key)


@app.get(
    "/brands/{brand_key}/snapshots/{run_id}/observations",
    tags=["snapshots"],
    response_model=ObservationsResponse,
    response_model_exclude_unset=True,
)
def snapshot_observations(brand_key: str, run_id: str) -> dict[str, Any]:
    """Raw provider responses and detected mentions for one run — the evidence behind every gap."""
    # Reads just this run's observations file (or a legacy line's inline copy; legacy
    # records are matched by their derived run_id too).
    record = store.get_snapshot(brand_key, run_id, include_raw=True)
    if record is None:
        raise HTTPException(status_code=404, detail=f"No snapshot '{run_id}' for brand '{brand_key}'")
    snap = normalize_snapshot(record, include_raw=True)
    return {
        "brand_key": brand_key,
        "run_id": snap["run_id"],
        "entities": snap["entities"],
        "raw_observations": snap["raw_observations"],
    }


@app.get(
    "/brands/{brand_key}/snapshots/{run_id}/bundle",
    tags=["snapshots"],
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}, "description": "Run bundle (zip)"}},
)
def snapshot_bundle(brand_key: str, run_id: str) -> Response:
    """Download one run as a verifiable bundle: every AI answer, the alias table, all configs and
    the results, with a SHA-256 manifest. `scripts/verify_bundle.py` recomputes every number from it
    without API keys (docs/METRICS_v2.md, "Reproducing results")."""
    from app.tracking.bundle import build_bundle

    record = store.get_snapshot(brand_key, run_id, include_raw=True)
    if record is None:
        raise HTTPException(status_code=404, detail=f"No snapshot '{run_id}' for brand '{brand_key}'")
    observations = record.pop("raw_observations", None) or []
    try:
        current = brands_registry.get_brand(brand_key).alias_table()
    except KeyError:
        current = ()
    data = build_bundle(record, observations, current_alias_table=current)
    filename = f"{brand_key}-{run_id[:8]}.zip"
    return Response(content=data, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/brands/{brand_key}/snapshots/{run_id}/calls", tags=["snapshots"], response_model=RunCallsResponse)
def snapshot_calls(brand_key: str, run_id: str) -> dict[str, Any]:
    """Every request this run sent to a real AI, retries included: model version, latency, tokens,
    list-price cost and a short error code, with a summary per provider. Empty for practice runs
    (they send nothing) and for runs older than the request log."""
    from app.collection import trace

    if store.get_snapshot(brand_key, run_id, include_raw=False) is None:
        raise HTTPException(status_code=404, detail=f"No snapshot '{run_id}' for brand '{brand_key}'")
    calls = trace.load(run_id)
    summary = [{**row, "label": provider_registry.provider_label(row["provider_id"])} for row in trace.summarize_run(calls)]
    return {"brand_key": brand_key, "run_id": run_id, "summary": summary, "calls": calls}


@app.get("/brands/{brand_key}/compare", tags=["snapshots"], response_model=CompareResponse)
def compare_runs(
    brand_key: str,
    from_run: str = Query(alias="from", description="Earlier run id"),
    to_run: str = Query(alias="to", description="Later run id"),
) -> dict[str, Any]:
    """Matched comparison of two runs (metrics v2): only questions × AIs × model versions both
    runs share are compared, so runs with different comparability keys can still be compared.
    Returns the paired change in your Visibility Index with its interval, the smallest change
    this comparison could have detected (MDE), a plain verdict, and the competitors' drift."""
    from app.analysis.matching import market_drift, match

    try:
        brand = brands_registry.get_brand(brand_key)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'") from exc
    runs = {r.get("run_id"): r for r in store.load_snapshots(brand_key)}
    metrics = {}
    for run_id in (from_run, to_run):
        record = runs.get(run_id)
        m = rescore.metrics_for(brand_key, record, brand=brand) if record else None
        if not m:
            raise HTTPException(status_code=404, detail=f"No scored answers for run '{run_id}'")
        metrics[run_id] = m
    before, after = metrics[from_run]["cells"], metrics[to_run]["cells"]
    result = match(before, after, "self", seed_basis=f"{from_run}|{to_run}")
    competitors = {}
    for cid in sorted(brand.competitor_ids()):
        c = match(before, after, cid, seed_basis=f"{from_run}|{to_run}")
        competitors[cid] = {k: c[k] for k in ("vi_before", "vi_after", "delta", "verdict")}
    return {
        "brand_key": brand_key,
        "from_run": from_run,
        "to_run": to_run,
        "self": result,
        "competitors": competitors,
        "market_drift": market_drift(before, after, brand.competitor_ids()),
    }


@app.get("/brands/{brand_key}/impact", tags=["snapshots"], response_model=ImpactResponse)
def get_impact(brand_key: str) -> dict[str, Any]:
    """Did visibility change after each completed action? (Metrics v2 impact ledger.)

    One entry per action moved to "done" (by hand or by a Campaign Studio publish), with the
    prediction frozen at that moment and an evaluation recomputed from the runs: the matched
    change in your Visibility Index on the questions the action targets, its interval, MDE and
    a plain verdict, plus robustness checks (untargeted questions, competitors' drift, placebo
    rate) and `confounded` when another action overlapped. Measured change after, not proof of
    cause. Also returns the uptake priors recalibrated from settled outcomes."""
    from app.recommendation.opportunity import UPTAKE_PRIOR
    from app.tracking import impact_ledger

    _brand_or_404(brand_key)
    evaluated = impact_ledger.evaluate_all(brand_key)
    return {
        "brand_key": brand_key,
        "entries": evaluated,
        "priors": {"default": dict(UPTAKE_PRIOR), "calibrated": impact_ledger.current_priors(brand_key)},
    }


# --------------------------------------------------------------------------- runs / jobs


@app.post("/brands/{brand_key}/runs", tags=["runs"], response_model=Job, status_code=status.HTTP_202_ACCEPTED)
def start_run(
    brand_key: str,
    body: RunRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Queue a tracking run. Poll `GET /jobs/{job_id}` for progress; runs execute one at a time.
    A run that asks a real AI spends its quota, so it needs the admin token when one is set;
    practice runs (synthetic / replay) are always open."""
    body = body or RunRequest()
    _brand_or_404(brand_key)
    try:
        live = _uses_live_ai(body.providers)
    except ValueError as exc:
        # Registry messages name the missing env var, never its value.
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _admin_if(live, x_admin_token)
    return jobs.submit(brand_key, providers=body.providers, samples=body.samples, round=body.round, live=live)


def _schedule_out(record: dict[str, Any], brand: Any) -> dict[str, Any]:
    try:
        providers = schedules.scheduled_provider_ids(record["providers"])
    except ValueError:
        providers = []
    job = jobs.get(record["last_job_id"]) if record["last_job_id"] else None
    return {
        **record,
        "resolved_providers": providers,
        "requests_per_run": quota.requests_per_provider(brand, record["samples"]) * len(providers),
        "last_status": job["status"] if job else None,
    }


@app.get("/brands/{brand_key}/schedule", tags=["runs"], response_model=ScheduleOut | None)
def get_schedule(brand_key: str) -> dict[str, Any] | None:
    """The brand's recurring run, or null when it has none."""
    brand = _brand_or_404(brand_key)
    record = schedules.get_schedule(brand_key)
    return None if record is None else _schedule_out(record, brand)


@app.put("/brands/{brand_key}/schedule", tags=["runs"], response_model=ScheduleOut)
def save_schedule(
    brand_key: str,
    body: ScheduleRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Create or replace the brand's recurring run (AC-8): daily or weekly at an hour in a time zone.
    It needs the admin token when one is set, even for practice data, because it keeps running after
    the visitor leaves. Anthropic is never scheduled (PRD §8). 422 with a reason if it is invalid; 409 if
    all schedules together would ask an AI more questions in a day than it allows."""
    brand = _brand_or_404(brand_key)
    _require_admin(x_admin_token)
    try:
        record = schedules.build_schedule(brand_key, **body.model_dump(), previous=schedules.get_schedule(brand_key))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    over = quota.over_daily_limit(record, brand)
    if over:
        raise HTTPException(status_code=409, detail=over)
    schedules.save_schedule(record)
    return _schedule_out(record, brand)


@app.delete("/brands/{brand_key}/schedule", tags=["runs"], response_model=ScheduleDeleteResponse)
def delete_schedule(
    brand_key: str, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Stop the brand's recurring run. A run it already started carries on. Needs the admin token
    when one is set."""
    _brand_or_404(brand_key)
    _require_admin(x_admin_token)
    return {"brand_key": brand_key, "deleted": schedules.delete_schedule(brand_key)}


@app.get("/jobs/{job_id}", tags=["runs"], response_model=Job)
def get_job(job_id: str) -> dict[str, Any]:
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Unknown job '{job_id}'")
    return job


@app.post("/jobs/{job_id}/cancel", tags=["runs"], response_model=Job)
def cancel_job(
    job_id: str, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Drop a queued job, or stop a running one at its next provider call (nothing is saved).
    Stopping a real-AI run needs the admin token when one is set."""
    _admin_if(bool((jobs.get(job_id) or {}).get("live")), x_admin_token)
    job = jobs.cancel(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=f"Unknown job '{job_id}'")
    if job["status"] in ("completed", "partial", "failed"):
        raise HTTPException(status_code=409, detail=f"Job already finished ({job['status']})")
    return job


@app.post("/jobs/{job_id}/skip", tags=["runs"], response_model=Job)
def skip_job(
    job_id: str,
    body: SkipRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Stop waiting on one AI provider (`provider_id`), or on all of them (`null`), and finish the
    run with the answers collected so far. A provider stuck on a rate limit is interrupted
    mid-wait. 409 unless the job is running (cancel a queued job instead); 422 if the job
    doesn't use that provider."""
    body = body or SkipRequest()
    _admin_if(bool((jobs.get(job_id) or {}).get("live")), x_admin_token)
    try:
        job = jobs.skip(job_id, body.provider_id)
    except JobNotRunning as exc:
        hint = " — cancel it instead" if str(exc) == "queued" else ""
        raise HTTPException(status_code=409, detail=f"Job is not running ({exc}){hint}") from exc
    except UnknownProvider as exc:
        raise HTTPException(status_code=422, detail=f"This run does not use provider '{exc}'") from exc
    if job is None:
        raise HTTPException(status_code=404, detail=f"Unknown job '{job_id}'")
    return job


@app.get("/jobs", tags=["runs"], response_model=list[Job])
def list_jobs(brand_key: str | None = Query(default=None)) -> list[dict[str, Any]]:
    """Recent jobs, oldest first, including ones from before the last restart; optionally one brand's."""
    return jobs.list(brand_key)


# --------------------------------------------------------------------------- recommendation board


def _source_check():
    # Imported lazily for the same reason as the pipeline: tests replace it.
    from app.pipeline import source_check

    return source_check


@app.get("/source-services", tags=["source map"], response_model=list[SourceServiceOut])
def list_source_services() -> list[dict[str, Any]]:
    """The services that can answer with web search on (keys are never exposed)."""
    from app.collection.sources import web_search

    return [
        {
            "provider_id": s.provider_id, "label": s.label, "configured": web_search.is_configured(s),
            "live": s.adapter is not None, "tested": s.adapter is None or s.provider_id in web_search.TESTED,
        }
        for s in web_search.SERVICES
    ]


@app.get("/brands/{brand_key}/source-map", tags=["source map"], response_model=SourceMapResponse)
def get_source_map(brand_key: str, check_id: str | None = Query(default=None)) -> dict[str, Any]:
    brand = _brand_or_404(brand_key)
    checks = source_store.load_all(brand_key)[::-1]
    check = checks[0] if checks else None
    if check_id is not None:
        check = next((c for c in checks if c["check_id"] == check_id), None)
        if check is None:
            raise HTTPException(status_code=404, detail=f"No source check '{check_id}' for '{brand_key}'")
    return {"check": check, "checks": checks, "question_count": _source_check().question_count(brand)}


@app.get("/brands/{brand_key}/source-map/{check_id}/answers", tags=["source map"], response_model=list[SourceAnswerOut])
def get_source_answers(brand_key: str, check_id: str) -> list[dict[str, Any]]:
    """The full answers of one check, with the pages each one cites and the statements that
    conflict with the owner's confirmed facts (Truth Check's rules; no AI is called)."""
    from app.analysis.truth_check import check_answer
    from app.brands import facts

    brand = _brand_or_404(brand_key)
    try:
        answers = source_store.load_answers(brand_key, check_id)
    except ValueError:
        answers = None
    if answers is None:
        raise HTTPException(status_code=404, detail=f"No source check '{check_id}' for '{brand_key}'")
    confirmed = facts.for_check(brand)

    def wrong(answer: dict[str, Any]) -> list[dict[str, Any]]:
        if not confirmed:
            return []
        claims = check_answer(
            answer["response_text"], answer["query_text"], confirmed, brand.alias_table(), brand.params.category
        )
        return [{"fact": c.fact, "said": c.said, "start": c.start, "end": c.end} for c in claims if c.verdict == "wrong"]

    return [{**a, "wrong_facts": wrong(a)} for a in answers]


@app.post(
    "/brands/{brand_key}/source-map", tags=["source map"], response_model=Job, status_code=status.HTTP_202_ACCEPTED
)
def start_source_check(
    brand_key: str,
    body: SourceCheckRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Queue a source check. Poll `GET /jobs/{job_id}`, then read `GET /brands/{brand_key}/source-map`.
    A live check spends quota or money, so it needs the admin token when one is set; practice data
    is always open. Asking again while one is waiting or running returns that one."""
    body = body or SourceCheckRequest()
    _brand_or_404(brand_key)
    _admin_if(body.provider_id != "demo", x_admin_token)
    for job in jobs.list(brand_key):
        if job.get("kind") == "source_check" and job["status"] in ("queued", "running"):
            return job
    try:
        return _queue_source_check(brand_key, body.provider_id, body.samples)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# --------------------------------------------------------------------------- language gap and website check


def _pick_check(checks: list[dict[str, Any]], check_id: str | None, what: str) -> dict[str, Any] | None:
    """The check asked for, else the newest (`checks` is newest first)."""
    if check_id is None:
        return checks[0] if checks else None
    check = next((c for c in checks if c["check_id"] == check_id), None)
    if check is None:
        raise HTTPException(status_code=404, detail=f"No {what} check '{check_id}'")
    return check


def _start_check(brand_key: str, kind: str, message: str, run: Any) -> dict[str, Any]:
    """Queue `run(on_progress)`, or return the job of this kind that is already waiting or running."""
    for job in jobs.list(brand_key):
        if job.get("kind") == kind and job["status"] in ("queued", "running"):
            return job

    def task(on_progress: Any) -> dict[str, Any]:
        run(on_progress)
        return {"message": "Check done"}

    return jobs.submit_task(brand_key, kind=kind, fn=task, message=message)


@app.get("/brands/{brand_key}/languages", tags=["languages"], response_model=LanguageGapResponse)
def get_languages(brand_key: str, check_id: str | None = Query(default=None)) -> dict[str, Any]:
    from app.distribution.copywriter import resolve_copy_provider
    from app.pipeline import language_check
    from app.querysets import languages

    brand = _brand_or_404(brand_key)
    checks = language_store.load_all(brand_key)[::-1]
    return {
        "setup": languages.get(brand),
        "services": language_check.services(),
        "can_draft": resolve_copy_provider() is not None,
        "check": _pick_check(checks, check_id, "language"),
        "checks": checks,
    }


@app.put("/brands/{brand_key}/languages", tags=["languages"], response_model=LanguageSetupOut)
def save_languages(
    brand_key: str,
    body: LanguageSetupRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Save the Hindi and Marathi questions and the names in Devanagari. For a pilot brand it needs
    the admin token when one is set, like its other settings."""
    from app.querysets import languages

    brand = _brand_or_404(brand_key)
    _admin_if(bool(brand.is_pilot), x_admin_token)
    try:
        return languages.save(brand, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/brands/{brand_key}/languages/draft", tags=["languages"], response_model=TranslationDraftOut)
def draft_languages(
    brand_key: str, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Ask an AI for the missing translations and names. Nothing is saved, and every draft comes back
    unapproved. One AI request, so it needs the admin token when one is set."""
    from app.distribution.copywriter import resolve_copy_provider
    from app.querysets import draft_translations

    brand = _brand_or_404(brand_key)
    _admin_if(True, x_admin_token)
    provider_id = resolve_copy_provider()
    if provider_id is None:
        raise HTTPException(status_code=422, detail="Drafting needs a Gemini or Groq key")
    try:
        return draft_translations.draft(brand, provider_id=provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        # The provider's own error text can hold a URL or a key: only its kind is passed on.
        logging.getLogger("app.languages").warning("Drafting translations failed (%s)", type(exc).__name__)
        raise HTTPException(status_code=502, detail="The AI did not answer. Try again in a minute") from exc


@app.get("/brands/{brand_key}/languages/{check_id}/answers", tags=["languages"], response_model=list[LanguageAnswerOut])
def get_language_answers(brand_key: str, check_id: str) -> list[dict[str, Any]]:
    _brand_or_404(brand_key)
    try:
        answers = language_store.load_answers(brand_key, check_id)
    except ValueError:
        answers = None
    if answers is None:
        raise HTTPException(status_code=404, detail=f"No language check '{check_id}'")
    return answers


@app.post(
    "/brands/{brand_key}/languages/check", tags=["languages"], response_model=Job, status_code=status.HTTP_202_ACCEPTED
)
def start_language_check(
    brand_key: str,
    body: LanguageCheckRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Queue a language check. Poll `GET /jobs/{job_id}`, then read `GET /brands/{brand_key}/languages`.
    A real AI spends quota or money, so it needs the admin token when one is set."""
    from app.pipeline import language_check

    body = body or LanguageCheckRequest()
    brand = _brand_or_404(brand_key)
    _admin_if(body.provider_id != language_check.DEMO, x_admin_token)
    try:
        reason = language_check.why_not(brand, body.provider_id, body.samples)
    except ValueError as exc:
        reason = str(exc)
    if reason:
        raise HTTPException(status_code=422, detail=reason)
    return _start_check(
        brand_key, "language_check", "Queued: language check",
        lambda on_progress: language_check.run_language_check(
            brand_key, provider_id=body.provider_id, samples=body.samples, on_progress=on_progress
        ),
    )


@app.get("/brands/{brand_key}/website", tags=["website"], response_model=WebsiteResponse)
def get_website(brand_key: str, check_id: str | None = Query(default=None)) -> dict[str, Any]:
    """The newest website check, and the code to paste in, built from today's confirmed facts."""
    from app.brands import facts
    from app.distribution.site_code import site_code
    from app.querysets import languages

    brand = _brand_or_404(brand_key)
    checks = website_store.load_all(brand_key)[::-1]
    last = next((c for c in checks if c["data_origin"] == "live"), None)
    address = last["final_url"] if last and last["pages"][0]["status"] == "ok" else None
    local_name = next(iter(languages.names(brand)[brands_registry.SELF_ENTITY_ID]), None)
    return {
        "check": _pick_check(checks, check_id, "website"),
        "checks": checks,
        "code": site_code(brand.name, brand.params.category, address, facts.load(brand_key), local_name),
        "last_url": last["url"] if last else None,
    }


@app.post("/brands/{brand_key}/website", tags=["website"], response_model=Job, status_code=status.HTTP_202_ACCEPTED)
def start_website_check(
    brand_key: str,
    body: WebsiteCheckRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Queue a check of the shop's site. A real address makes this server fetch pages, so on a locked
    demo it needs the admin token; the made-up practice site is always open."""
    from app.pipeline import website_check

    url = (body.url if body else None) or None
    _brand_or_404(brand_key)
    _admin_if(url is not None, x_admin_token)
    if url is not None:
        try:
            website_check.clean_address(url)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _start_check(
        brand_key, "website_check", "Queued: website check",
        lambda on_progress: website_check.run_website_check(brand_key, url=url, on_progress=on_progress),
    )


# --------------------------------------------------------------------------- experiments and the weekly brief


def _experiment_action(fn: Any, brand_key: str, *args: Any, **kwargs: Any) -> dict[str, Any]:
    """Runs one experiment change with its errors worded for the API."""
    from app.tracking.experiments import CannotPlan

    try:
        return fn(brand_key, *args, **kwargs)
    except CannotPlan as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"No experiment {exc} for '{brand_key}'") from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/brands/{brand_key}/brief", tags=["brief"], response_model=BriefOut)
def get_brief(brand_key: str) -> dict[str, Any]:
    """The weekly brief: what changed, what is wrong and the one thing to do next. Chosen by fixed
    rules from stored results; no AI is called."""
    from app.tracking.brief import weekly_brief

    _brand_or_404(brand_key)
    return weekly_brief(brand_key, jobs.list(brand_key))


@app.get("/brands/{brand_key}/experiments", tags=["experiments"], response_model=list[ExperimentOut])
def list_experiments(brand_key: str) -> list[dict[str, Any]]:
    """Planned experiments, oldest first, each with where it stands and, once decided, its one result."""
    from app.tracking import experiments

    _brand_or_404(brand_key)
    return experiments.load(brand_key)


@app.post("/brands/{brand_key}/experiments/plan", tags=["experiments"], response_model=ExperimentPlan)
def plan_experiment(brand_key: str, body: ExperimentRequest) -> dict[str, Any]:
    """What testing this fix would take: its questions, the smallest change it could detect and the
    number of AI requests. Saves nothing. 422 `{code, message}` when the fix can't be tested."""
    from app.tracking import experiments

    _brand_or_404(brand_key)
    return _experiment_action(experiments.draft, brand_key, **body.model_dump())


@app.post(
    "/brands/{brand_key}/experiments", tags=["experiments"], response_model=ExperimentOut, status_code=status.HTTP_201_CREATED
)
def lock_experiment(
    brand_key: str, body: ExperimentRequest, x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC)
) -> dict[str, Any]:
    """Lock a plan. It can't be edited afterwards, only stopped. A web experiment on a live service
    starts its own source checks, so it needs the admin token when one is set."""
    from app.tracking import experiments

    _brand_or_404(brand_key)
    plan = _experiment_action(experiments.draft, brand_key, **body.model_dump())
    _admin_if(plan["live"] and plan["surface"] == experiments.WEB, x_admin_token)
    return _experiment_action(experiments.lock, brand_key, **body.model_dump())


@app.post("/brands/{brand_key}/experiments/{experiment_id}/fix", tags=["experiments"], response_model=ExperimentOut)
def record_experiment_fix(brand_key: str, experiment_id: str) -> dict[str, Any]:
    """The fix has been made, now. For a board suggestion this moves its card to Done. 409 when the
    experiment isn't waiting for a fix or has no check to compare with yet."""
    from app.tracking import experiments

    _brand_or_404(brand_key)
    return _experiment_action(experiments.record_fix, brand_key, experiment_id)


@app.post("/brands/{brand_key}/experiments/{experiment_id}/stop", tags=["experiments"], response_model=ExperimentOut)
def stop_experiment(brand_key: str, experiment_id: str) -> dict[str, Any]:
    """End an experiment without a result. 409 when it has already ended."""
    from app.tracking import experiments

    _brand_or_404(brand_key)
    return _experiment_action(experiments.stop, brand_key, experiment_id)


def _board_store():
    # Imported lazily, like the pipeline/question-set modules: it binds `app.tracking.store`
    # by name at import time, so importing it only when needed keeps tests that fake out
    # `app.tracking.store` (rather than monkeypatching its attributes) from permanently
    # poisoning that binding for the rest of the test session.
    from app.tracking import board

    return board


def _brand_known(brand_key: str) -> bool:
    """True for a registered brand (pilot or user-created) or a legacy brand that only has
    stored snapshots — everything `GET /brands` would list."""
    try:
        brands_registry.get_brand(brand_key)
        return True
    except KeyError:
        return brand_key in store.brand_keys_with_data()


@app.get("/brands/{brand_key}/board", tags=["board"], response_model=BoardState)
def get_board(brand_key: str) -> dict[str, Any]:
    """The brand's recommendation board: which column each suggestion sits in. `cards` is
    `{}` when nothing has been saved yet. 404 for an unknown brand. Allowed for the sample
    (pilot) brands too — the board holds the user's own decisions, not the brand's config."""
    if not _brand_known(brand_key):
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'")
    return _board_store().load_board(brand_key)


@app.put("/brands/{brand_key}/board", tags=["board"], response_model=BoardState)
def save_board(brand_key: str, body: BoardState) -> dict[str, Any]:
    """Replace the brand's board (drag-and-drop moves, approve/reject/save-for-later).
    422 if the body's `brand_key` doesn't match the path, an unknown column, too many cards,
    or a too-long card key; 404 for an unknown brand."""
    if body.brand_key != brand_key:
        raise HTTPException(
            status_code=422, detail=f"Body brand_key {body.brand_key!r} does not match path {brand_key!r}"
        )
    if not _brand_known(brand_key):
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'")
    cards = {key: card.model_dump() for key, card in body.cards.items()}
    try:
        return _board_store().save_board(brand_key, cards)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# --------------------------------------------------------------------------- campaigns (Campaign Studio)


def _campaigns():
    # Lazy for the same reason as `_board_store`: the service imports the brand registry and the
    # tracking store/board inside its functions, and the image/channel packages only when used.
    from app.distribution import service

    return service


def _recover_campaigns() -> None:
    try:
        _campaigns().recover_stale_generating()
    except (OSError, ValueError):
        logging.getLogger("app.distribution").exception("Could not recover stale campaign jobs")


_recover_campaigns()


def _admin_token() -> str | None:
    from app.config.settings import Settings

    token = Settings().admin_token
    return token.strip() if token and token.strip() else None




def _check_admin(header: str | None) -> tuple[bool, str | None]:
    """(token_configured, actor). Raises 401 when a token is configured and the header is wrong."""
    token = _admin_token()
    if token is None:
        return False, "user"
    if header is None or not hmac.compare_digest(header.encode(), token.encode()):
        return True, None
    return True, "admin"


@contextlib.contextmanager
def _campaign_errors() -> Iterator[None]:
    service = _campaigns()
    from app.distribution.gate import GateError

    try:
        yield
    except service.CampaignBusy as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except GateError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except service.CampaignNotFound as exc:
        raise HTTPException(status_code=404, detail=f"Unknown campaign '{exc}'") from exc
    except service.RecommendationNotFound as exc:
        raise HTTPException(status_code=404, detail=f"No stored snapshot has recommendation '{exc}'") from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown brand or item {exc}") from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _known_brand_or_404(brand_key: str) -> None:
    if not _brand_known(brand_key):
        raise HTTPException(status_code=404, detail=f"Unknown brand '{brand_key}'")


@app.get("/channels", tags=["campaigns"], response_model=list[ChannelStatusOut])
def list_channels() -> list[dict[str, Any]]:
    """Every channel adapter and whether it can publish now (connected), only export, or is disabled.
    Reads settings only — never calls a platform. Credentials are never returned."""
    return [asdict(s) for s in _campaigns().channel_statuses()]


@app.get("/brands/{brand_key}/channels", tags=["campaigns"], response_model=list[ChannelStatusOut])
def list_brand_channels(brand_key: str) -> list[dict[str, Any]]:
    """Like GET /channels, but with this brand's connected accounts (falling back to the server's
    .env credentials for channels the brand hasn't connected). Never calls a platform."""
    _known_brand_or_404(brand_key)
    return [asdict(s) for s in _campaigns().channel_statuses(brand_key)]


# --------------------------------------------------------------------------- connected accounts


def _accounts():
    from app.distribution import accounts

    return accounts


def _oauth():
    from app.distribution import oauth

    return oauth


def _require_admin(header: str | None) -> str:
    configured, actor = _check_admin(header)
    if configured and actor is None:
        raise HTTPException(status_code=401, detail="Missing or wrong X-Admin-Token")
    return actor or "user"


def _account_channel_or_404(channel: str, *, allow_whatsapp: bool = False) -> None:
    allowed = _accounts().STATUS_CHANNELS if allow_whatsapp else _accounts().ACCOUNT_CHANNELS
    if channel not in allowed:
        raise HTTPException(status_code=404, detail=f"No account to connect for channel '{channel}'")


@contextlib.contextmanager
def _account_errors() -> Iterator[None]:
    accounts, oauth = _accounts(), _oauth()
    try:
        yield
    except accounts.SecretKeyMissing as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None
    except oauth.OAuthNotConfigured as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except accounts.AccountError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None


def _account_audit(brand_key: str, actor: str, action: str, channel: str, **context: Any) -> None:
    _campaigns()._audit(brand_key, actor, action, f"account:{channel}", **context)


@app.get("/brands/{brand_key}/accounts", tags=["accounts"], response_model=list[AccountStatusOut])
def list_accounts(brand_key: str) -> list[dict[str, Any]]:
    """The brand's account on each channel (facebook_page, instagram, x, linkedin, google_business,
    whatsapp): state, how it's connected, whether the Connect button works, and the manual form's
    fields. Never returns a token."""
    _known_brand_or_404(brand_key)
    return [asdict(a) for a in _accounts().account_statuses(brand_key)]


@app.put("/brands/{brand_key}/accounts/{channel}", tags=["accounts"], response_model=AccountStatusOut)
def put_account(
    brand_key: str,
    channel: str,
    body: ManualAccountRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Connect manually: all of the channel's `manual_fields` (422 names a missing/invalid field,
    never its value). Replaces any existing account for the channel. 503 without SECRET_KEY."""
    actor = _require_admin(x_admin_token)
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel)
    with _account_errors():
        _accounts().set_manual(brand_key, channel, body.fields)
    _account_audit(brand_key, actor, "account.connect", channel, method="manual")
    return asdict(_accounts().account_status(brand_key, channel))


@app.delete("/brands/{brand_key}/accounts/{channel}", tags=["accounts"], response_model=AccountStatusOut)
def delete_account(
    brand_key: str,
    channel: str,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Disconnect: forget the brand's stored credentials for the channel (the platform-side app
    authorisation stays until the user removes it there). Returns the new status."""
    actor = _require_admin(x_admin_token)
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel)
    with _account_errors():
        existed = _accounts().delete_account(brand_key, channel)
    if existed:
        _account_audit(brand_key, actor, "account.disconnect", channel)
    return asdict(_accounts().account_status(brand_key, channel))


@app.post("/brands/{brand_key}/accounts/{channel}/test", tags=["accounts"], response_model=AccountTestResponse)
def test_account(
    brand_key: str,
    channel: str,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """One cheap read-only call to the platform with the brand's effective credentials (e.g. the
    Page's name, the X user). Refreshes an expired token first when possible."""
    _require_admin(x_admin_token)
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel, allow_whatsapp=True)
    ok, detail = _oauth().test_account(brand_key, channel)
    return {"ok": ok, "detail": detail}


@app.post("/brands/{brand_key}/accounts/{channel}/oauth/start", tags=["accounts"], response_model=OAuthStartResponse)
def oauth_start(
    brand_key: str,
    channel: str,
    body: OAuthStartRequest | None = None,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Begin the Connect flow: send the browser to `authorize_url`. The platform comes back to
    GET /oauth/{channel}/callback, which redirects to the app. 409 when the platform's OAuth app
    isn't configured on the server, 503 without SECRET_KEY."""
    _require_admin(x_admin_token)
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel)
    with _account_errors():
        url = _oauth().start(brand_key, channel, body.return_to if body else None)
    return {"authorize_url": url}


@app.get(
    "/oauth/{channel}/callback",
    tags=["accounts"],
    response_class=RedirectResponse,
    status_code=302,
    responses={302: {"description": "Back to the app: ?connected= | ?connect_choose= | ?connect_error=&reason="}},
)
def oauth_callback(
    channel: str,
    code: str | None = Query(default=None, max_length=4096),
    state: str | None = Query(default=None, max_length=4096),
    error: str | None = Query(default=None, max_length=200),
) -> RedirectResponse:
    """Where the platform sends the browser after consent (no admin token — the signed, single-use
    `state` protects it). Redirects to FRONTEND_BASE_URL + return_to with `connected=<channel>`,
    `connect_choose=<channel>` (several Pages/orgs/locations: pick one) or
    `connect_error=<channel>&reason=<code>`; also `offer=instagram` when a connected Facebook Page
    has a linked Instagram account ready to choose. `#accounts` is added for the details page."""
    target = _oauth().handle_callback(channel, code=code, state=state, error=error)
    return RedirectResponse(target, status_code=302)


@app.get("/brands/{brand_key}/accounts/{channel}/choices", tags=["accounts"], response_model=list[AccountChoiceOut])
def account_choices(brand_key: str, channel: str) -> list[dict[str, str]]:
    """The options found by the last Connect (Pages, LinkedIn member/organisations, GBP locations,
    Instagram accounts) waiting for a pick; empty when none or expired (30 min)."""
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel)
    with _account_errors():
        return _accounts().pending_choices(brand_key, channel)


@app.post("/brands/{brand_key}/accounts/{channel}/choose", tags=["accounts"], response_model=AccountStatusOut)
def account_choose(
    brand_key: str,
    channel: str,
    body: AccountChooseRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Connect the chosen option (404 when it isn't pending any more)."""
    actor = _require_admin(x_admin_token)
    _known_brand_or_404(brand_key)
    _account_channel_or_404(channel)
    with _account_errors():
        _accounts().choose(brand_key, channel, body.id)
    _account_audit(brand_key, actor, "account.connect", channel, method="oauth")
    return asdict(_accounts().account_status(brand_key, channel))


@app.get("/brands/{brand_key}/campaigns", tags=["campaigns"], response_model=list[CampaignOut])
def list_campaigns(brand_key: str) -> list[dict[str, Any]]:
    """The brand's campaigns, newest first."""
    _known_brand_or_404(brand_key)
    with _campaign_errors():
        return [asdict(c) for c in _campaigns().list_campaigns(brand_key)]


@app.post(
    "/brands/{brand_key}/campaigns",
    tags=["campaigns"],
    response_model=CreateCampaignResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def create_campaign(
    brand_key: str,
    body: CreateCampaignRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Start a campaign for a stored recommendation (it keeps the recommendation's gap_id, AC-7). The
    campaign comes back "generating" with its job (kind "campaign"): poll `GET /jobs/{job_id}`, then
    refetch the campaign. The recommendation's board card moves to "in progress". Drafting with a
    hosted model spends API credit, so it needs the admin token when one is set."""
    _admin_if(_campaigns_use_hosted_ai(), x_admin_token)
    with _campaign_errors():
        campaign, job = _campaigns().create_campaign(brand_key, body.recommendation_id, jobs=jobs)
    return {"campaign": asdict(campaign), "job": job}


@app.get("/brands/{brand_key}/campaigns/{campaign_id}", tags=["campaigns"], response_model=CampaignOut)
def get_campaign(brand_key: str, campaign_id: str) -> dict[str, Any]:
    with _campaign_errors():
        return asdict(_campaigns().get_campaign(brand_key, campaign_id))


@app.patch("/brands/{brand_key}/campaigns/{campaign_id}/variants/{channel}", tags=["campaigns"], response_model=CampaignOut)
def patch_variant(brand_key: str, campaign_id: str, channel: str, body: VariantPatch) -> dict[str, Any]:
    """Edit one channel's copy (only the fields sent). Editing an approved campaign's content revokes
    the approval (status back to "ready"). 409 while the campaign is still generating."""
    patch = body.model_dump(exclude_unset=True)
    for key in ("text", "hashtags", "enabled"):  # null means "leave as is" for these
        if patch.get(key, 0) is None:
            patch.pop(key)
    with _campaign_errors():
        return asdict(_campaigns().edit_variant(brand_key, campaign_id, channel, patch))


@app.post("/brands/{brand_key}/campaigns/{campaign_id}/deliverables/{index}", tags=["campaigns"], response_model=CampaignOut)
def update_deliverable(brand_key: str, campaign_id: str, index: int, body: DeliverablePatch) -> dict[str, Any]:
    """Edit a deliverable's title/body (export-only content, so approval is not affected)."""
    patch = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    with _campaign_errors():
        return asdict(_campaigns().edit_deliverable(brand_key, campaign_id, index, patch))


@app.post("/brands/{brand_key}/campaigns/{campaign_id}/regenerate-image", tags=["campaigns"], response_model=CampaignOut)
def regenerate_image(
    brand_key: str,
    campaign_id: str,
    body: RegenerateImageRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Generate a new image for one format (synchronous, ~5-40s with a hosted model) and switch the
    channels using that format to it. Older images stay available. Revokes approval if it changes
    an approved variant. Needs the admin token when one is set and a hosted image model is keyed."""
    _admin_if(_campaigns_use_hosted_ai(), x_admin_token)
    with _campaign_errors():
        return asdict(
            _campaigns().regenerate_image(
                brand_key, campaign_id, format=body.format, prompt=body.prompt, style=body.style, seed=body.seed,
                overlay_text=body.overlay_text,
            )
        )


@app.post("/brands/{brand_key}/campaigns/{campaign_id}/approve", tags=["campaigns"], response_model=CampaignOut)
def approve_campaign(
    brand_key: str,
    campaign_id: str,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Approve the campaign exactly as it is now: each enabled variant's content hash is recorded, and
    only that content can be published. Needs X-Admin-Token when ADMIN_TOKEN is set (401 otherwise)."""
    _configured, actor = _check_admin(x_admin_token)
    if actor is None:
        raise HTTPException(status_code=401, detail="Missing or wrong X-Admin-Token")
    with _campaign_errors():
        return asdict(_campaigns().approve(brand_key, campaign_id, actor=actor))


@app.post("/brands/{brand_key}/campaigns/{campaign_id}/publish", tags=["campaigns"], response_model=CampaignOut)
def publish_campaign(
    brand_key: str,
    campaign_id: str,
    body: PublishRequest,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Publish (or export) to the given channels. Each attempt is logged as an event, whatever the
    outcome (AC-10): "published" (the platform returned the post; `external_url` links to it),
    "exported" (nothing sent: export pack, WhatsApp share link, or a channel with no account at all —
    `note` says which), "failed" (the platform refused; "reconnect" when the token was rejected), or
    "blocked" (not approved, edited since approval, validation, missing admin token, or an account
    that is saved but can't post — e.g. expired, or Instagram without a public PUBLIC_BASE_URL).
    POST …/preflight shows what would happen without sending anything.

    With ADMIN_TOKEN set, X-Admin-Token is required (401). Without ADMIN_TOKEN only sandbox, export
    and whatsapp are allowed: other channels in the request are logged "blocked" and the rest is
    published (200); if no requested channel is allowed → 403 (the refused attempts are still logged).
    Campaign status counts only published/failed attempts since approval."""
    from app.distribution.gate import LOCAL_CHANNELS

    service = _campaigns()
    configured, actor = _check_admin(x_admin_token)
    channels = list(dict.fromkeys(body.channels))
    with _campaign_errors():
        if configured and actor is None:
            service.record_blocked(brand_key, campaign_id, channels, "Missing or wrong X-Admin-Token", actor="anonymous")
            raise HTTPException(status_code=401, detail="Missing or wrong X-Admin-Token")
        refused: dict[str, str] = {}
        if not configured:
            msg = "Set ADMIN_TOKEN to publish to real channels"
            refused = {c: msg for c in channels if c not in LOCAL_CHANNELS}
            if len(refused) == len(channels):  # nothing allowed at all → 403 (attempts still logged)
                service.record_blocked(brand_key, campaign_id, channels, msg, actor=actor or "user")
                raise HTTPException(status_code=403, detail=msg)
        # Mixed request: allowed channels go out, refused ones are logged "blocked" (200).
        return asdict(service.publish(brand_key, campaign_id, channels, actor=actor or "user", refused=refused))


@app.post("/brands/{brand_key}/campaigns/{campaign_id}/preflight", tags=["campaigns"], response_model=list[PreflightOut])
def preflight_campaign(brand_key: str, campaign_id: str, body: PublishRequest) -> list[dict[str, Any]]:
    """Dry run of POST …/publish: for each channel, whether it would post now (with the brand's
    account), only export (WhatsApp share link / export pack / no account) or be refused — and why.
    Contacts no platform, logs no event and changes nothing, so it needs no admin token. Without
    ADMIN_TOKEN on the server, real channels are reported "blocked" (publish would refuse them)."""
    from app.distribution.gate import LOCAL_CHANNELS

    with _campaign_errors():
        plans = _campaigns().preflight(brand_key, campaign_id, list(body.channels))
    if _admin_token() is None:
        for p in plans:
            if p["channel"] not in LOCAL_CHANNELS and p["action"] != "blocked":
                p["action"], p["detail"] = "blocked", "Set ADMIN_TOKEN on the server to publish to real channels"
    return plans


@app.get(
    "/brands/{brand_key}/campaigns/{campaign_id}/export.zip",
    tags=["campaigns"],
    response_class=Response,
    responses={200: {"content": {"application/zip": {}}, "description": "Images, copy per channel, deliverables, README"}},
)
def export_campaign(brand_key: str, campaign_id: str) -> Response:
    """Download the export pack (works in any status; sends nothing anywhere)."""
    with _campaign_errors():
        data = _campaigns().export_zip(brand_key, campaign_id)
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{campaign_id}.zip"'},
    )


@app.delete("/brands/{brand_key}/campaigns/{campaign_id}", tags=["campaigns"], response_model=CampaignDeleteResponse)
def delete_campaign(
    brand_key: str,
    campaign_id: str,
    x_admin_token: str | None = Header(default=None, description=ADMIN_HEADER_DOC),
) -> dict[str, Any]:
    """Delete a campaign and its images (its audit-log entries stay). Needs X-Admin-Token when
    ADMIN_TOKEN is set."""
    _configured, actor = _check_admin(x_admin_token)
    if actor is None:
        raise HTTPException(status_code=401, detail="Missing or wrong X-Admin-Token")
    with _campaign_errors():
        if not _campaigns().delete_campaign(brand_key, campaign_id, actor=actor):
            raise HTTPException(status_code=404, detail=f"Unknown campaign '{campaign_id}'")
    return {"campaign_id": campaign_id, "deleted": True}


_MEDIA_DIR_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
_MEDIA_FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}\.(png|jpg|jpeg)$")
_MEDIA_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg"}


@app.get(
    "/media/{campaign_id}/{filename}",
    tags=["campaigns"],
    response_class=FileResponse,
    responses={200: {"content": {"image/png": {}, "image/jpeg": {}}, "description": "A generated image"}},
)
def get_media(campaign_id: str, filename: str) -> FileResponse:
    """A generated campaign image (PNG, or its JPEG copy for Instagram). Public on purpose: Instagram
    fetches images from PUBLIC_BASE_URL/media/... Only plain file names inside the media root."""
    from app.distribution import store as campaign_store

    match = _MEDIA_FILE_RE.match(filename)
    if not _MEDIA_DIR_RE.match(campaign_id) or not match:
        raise HTTPException(status_code=404, detail="Not found")
    root = campaign_store.media_root().resolve()
    path = (root / campaign_id / filename).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(path, media_type=_MEDIA_TYPES[match.group(1).lower()])
