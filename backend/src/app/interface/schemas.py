"""Pydantic request/response models for the HTTP API (docs/CONTRACT.md §2, §7).

Snapshots are built as plain dicts: the stored record is already contract-shaped
(CONTRACT §5) and `app.interface.snapshots.normalize_snapshot` fills legacy gaps. The
`Snapshot*` / `Observation*` models below describe those payloads for OpenAPI; they allow
extra keys and their routes use `response_model_exclude_unset`, so nothing the normaliser
emits is dropped or added.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

JobStatus = Literal["queued", "running", "completed", "partial", "failed", "cancelled", "interrupted"]


class BrandSummary(BaseModel):
    brand_key: str = Field(examples=["gajanan_vada_pav"])
    brand: str = Field(description="Display name", examples=["Gajanan Vada Pav"])
    has_data: bool = Field(description="True when at least one snapshot is stored for this brand")
    is_pilot: bool = Field(description="True for the three built-in pilot brands")
    question_count: int | None = Field(
        default=None,
        description="Scored questions the next run would ask (same as the question set's scored_count); "
        "null for a brand that only has stored snapshots and no setup",
        examples=[20],
    )


class CreateBrandRequest(BaseModel):
    """Brand setup (PRD §13.2). Validation beyond shape (AC-1) happens in `create_brand`."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "name": "Ashok Vada Pav",
                    "category": "vada pav stall",
                    "cities": ["Mumbai"],
                    "audiences": ["office workers", "college students"],
                    "competitors": ["Gajanan Vada Pav", "Aaram Vada Pav"],
                    "aliases": ["Ashok VP"],
                    "jobs_to_be_done": ["get a quick breakfast near the station"],
                    "use_cases": ["office party catering"],
                    "tasks": ["cater vada pav for a birthday party"],
                }
            ]
        }
    )

    name: str = Field(min_length=1)
    category: str = Field(min_length=1)
    cities: list[str] = Field(default_factory=list)
    audiences: list[str] = Field(default_factory=list)
    competitors: list[str] = Field(default_factory=list)
    aliases: list[str] = Field(default_factory=list)
    jobs_to_be_done: list[str] = Field(
        default_factory=list,
        description="What customers come to the brand for, e.g. 'get a quick breakfast near the station' "
        "(max 10). Each one adds questions, so a brand with none gets a thin question set.",
    )
    use_cases: list[str] = Field(
        default_factory=list,
        description="Occasions the product is bought for, e.g. 'office party catering' (max 10)",
    )
    tasks: list[str] = Field(
        default_factory=list,
        description="Jobs a customer might hire the brand to do, e.g. 'cater vada pav for a birthday party' (max 10)",
    )


class BrandDeleteResponse(BaseModel):
    brand_key: str
    deleted: bool = True


class BrandProfile(BaseModel):
    """A brand's full saved setup (PRD §13.2). Returned by `GET /brands/{brand_key}` for a
    pilot (read from its built-in config) or a user-created brand (read from
    `brands.json`); a legacy brand that only has stored snapshots has no profile (404)."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "brand_key": "gajanan_vada_pav",
                    "brand": "Gajanan Vada Pav",
                    "is_pilot": True,
                    "category": "vada pav outlet",
                    "cities": ["Mumbai"],
                    "competitors": ["Ashok Vada Pav", "Aaram Vada Pav", "Graduate Vada Pav", "Jumbo King", "Goli Vada Pav"],
                    "aliases": ["Gajanan"],
                    "audiences": ["street food lovers", "office-goers", "students"],
                    "jobs_to_be_done": ["find a quick, tasty street food snack in Mumbai"],
                }
            ]
        }
    )

    brand_key: str = Field(examples=["gajanan_vada_pav"])
    brand: str = Field(description="Display name", examples=["Gajanan Vada Pav"])
    is_pilot: bool = Field(description="True for the three built-in pilot brands (read-only)")
    category: str
    cities: list[str]
    competitors: list[str]
    aliases: list[str] = Field(description="Extra names for the brand itself, beyond its display name")
    audiences: list[str]
    jobs_to_be_done: list[str]


class UpdateBrandRequest(BaseModel):
    """`PUT /brands/{brand_key}` body. Validated exactly like `CreateBrandRequest`; 403 for
    a pilot brand, 404 unknown, 422 invalid. `brand_key` itself never changes, even when
    `name` does. Changing `competitors` or `aliases` starts a new trend baseline
    (comparability_key) for runs made after the edit — see `tracking.snapshot.comparability_key`."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "name": "Ashok Vada Pav",
                    "category": "vada pav stall",
                    "cities": ["Mumbai", "Thane"],
                    "audiences": ["office workers", "college students"],
                    "competitors": ["Gajanan Vada Pav", "Aaram Vada Pav"],
                    "aliases": ["Ashok VP"],
                    "jobs_to_be_done": ["get a quick breakfast near the station"],
                }
            ]
        }
    )

    name: str = Field(min_length=1)
    category: str = Field(min_length=1)
    cities: list[str] = Field(default_factory=list)
    audiences: list[str] = Field(default_factory=list)
    competitors: list[str] = Field(default_factory=list)
    aliases: list[str] = Field(default_factory=list)
    jobs_to_be_done: list[str] = Field(default_factory=list)


class RunRequest(BaseModel):
    providers: str = Field(
        default="auto",
        description='"auto" = every configured live provider (falls back to "synthetic" if none); '
        'or a comma-separated list such as "gemini,groq" or "synthetic".',
        examples=["auto", "synthetic", "gemini,groq"],
    )
    samples: int = Field(
        default=3,
        ge=1,
        le=10,
        description="How many times each question is asked per provider. AI answers vary from one ask to the "
        "next, so more answers give a steadier score and a narrower confidence range, at the cost of more API calls.",
    )
    round: int | None = Field(
        default=None,
        ge=1,
        description="Synthetic demo data only: which simulated week to generate. Omit (null) to pick the next "
        "round automatically; real providers ignore it.",
    )


QuestionSource = Literal["template", "custom"]


class QuestionIn(BaseModel):
    text: str = Field(description="The question, as a customer would type it (3-200 characters)")
    intent_type: str = Field(default="custom", description='A template intent type, or "custom"')
    source: QuestionSource = "custom"
    enabled: bool = True


class SaveQuestionsRequest(BaseModel):
    questions: list[QuestionIn]


class Question(BaseModel):
    id: int = Field(description="Position in the list (stable until the list is saved again)")
    text: str
    intent_type: str
    source: QuestionSource
    enabled: bool
    names_brand: bool = Field(description="True when the question mentions the brand itself")
    scored: bool = Field(description="enabled and not names_brand: counts toward Coverage, Prominence and SoV")


class QuestionSet(BaseModel):
    brand_key: str
    customized: bool = Field(description="True when the brand has a saved (edited) question list")
    questions: list[Question]
    scored_count: int = Field(description="Enabled questions that count toward scores")
    unscored_count: int = Field(description="Enabled questions that name the brand: asked, but not scored")
    fact_questions: list[str] = Field(
        default_factory=list,
        description="Extra brand-named questions the next run asks for the owner's confirmed facts (never scored)",
    )
    content_hash: str = Field(
        description="Content hash of the query set the next run would use. Equals that run's snapshot "
        "query_set_content_hash; differs from the latest snapshot's when the questions changed since"
    )


class FactHours(BaseModel):
    open: str = Field(description="24-hour clock, HH:MM", examples=["07:00"])
    close: str = Field(description="24-hour clock; the same as `open` means open 24 hours", examples=["22:00"])


class FactPrice(BaseModel):
    item: str = Field(examples=["vada pav"])
    min: float = Field(description="Rupees")
    max: float | None = Field(default=None, description="Rupees; omit when there is one price")


class FactService(BaseModel):
    name: str = Field(examples=["home delivery"])
    offered: bool


class BrandFactsIn(BaseModel):
    """What the owner confirms about the business. Leave out anything not confirmed: it is then
    never checked. Limits and formats are validated in `app.brands.facts` (422)."""

    address: str = ""
    areas: list[str] = Field(default_factory=list, description="Areas the business has a shop in")
    hours: FactHours | None = None
    closed_days: list[str] | None = Field(
        default=None, description="Weekly closed days; [] = open every day; null = not confirmed"
    )
    prices: list[FactPrice] = Field(default_factory=list)
    services: list[FactService] = Field(default_factory=list)
    ask_in_checks: bool = Field(default=True, description="Ask up to 4 brand-named fact questions in every check")


class BrandFacts(BrandFactsIn):
    brand_key: str
    updated_at: str | None = None
    fact_questions: list[str] = Field(description="The questions the next check adds for these facts")


class FactExample(BaseModel):
    observation_id: str
    provider_id: str
    question: str
    verdict: Literal["right", "wrong", "unclear"]
    said: str = Field(description="The statement that was compared")
    quote: str = Field(description="The sentence or list item it comes from")


class FactCheck(BaseModel):
    fact: str = Field(description='"location", "hours", "closed_days", "price:<item>" or "service:<name>"')
    wrong: int
    right: int
    unclear: int = Field(description="Answers that mention the fact in a way the rules can't settle")
    stated: int = Field(description="wrong + right: the answers the share is computed over")
    wrong_share: float | None = Field(description="wrong / stated, 0–1; null when no answer states the fact")
    ci: list[float] | None = Field(description="95% Wilson interval of wrong_share over `readings`")
    readings: int = Field(description="Independent question × AI readings behind `stated`")
    answers: int = Field(description="Answers looked at")
    evidence_refs: list[str] = Field(description="Observation ids of the wrong answers")
    examples: list[FactExample]


class TruthCheckResponse(BaseModel):
    brand_key: str
    run_id: str | None = Field(description="The run whose answers were checked; null when there is none")
    checked_at: str | None = Field(description="When those answers were collected")
    data_origin: str | None
    confirmed: bool = Field(description="False until the owner confirms at least one fact")
    by_name_answers: int = Field(description="Stored answers to questions that name the brand")
    facts: list[FactCheck]


class RivalSuggestion(BaseModel):
    name: str
    answers: int = Field(description="Scored answers naming it, counted like a tracked rival")
    questions: int = Field(description="Different questions those answers came from")
    share: float = Field(description="answers / total_answers, 0–1")
    ci: list[float] = Field(description="95% Wilson interval of share, one reading per question")
    providers: list[str]
    evidence_refs: list[str]


class RivalSpelling(BaseModel):
    name: str
    entity_id: str = Field(description="The tracked business this looks like another spelling of")
    answers: int


class RivalsResponse(BaseModel):
    brand_key: str
    run_id: str | None
    total_answers: int
    total_questions: int
    rivals: list[RivalSuggestion]
    spellings: list[RivalSpelling]
    added: list[str] = Field(description="Rivals tracked from here on a sample brand; these can be removed")
    dismissed: list[str]
    can_track: bool = Field(description="False when the brand already tracks the maximum number of rivals")


class RivalChoice(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    choice: Literal["track", "dismiss", "reset"] = Field(description='"reset" undoes either of the others')


ProviderState = Literal["queued", "running", "waiting", "skipped", "done"]


class ProviderProgress(BaseModel):
    """One provider's share of a running job (CONTRACT §7)."""

    provider_id: str = Field(examples=["groq"])
    label: str = Field(examples=["Groq"])
    done: int = Field(description="Planned calls finished for this provider (skipped calls count as done)")
    total: int = Field(description="Planned calls for this provider")
    succeeded: int
    failed: int
    state: ProviderState
    note: str | None = Field(
        default=None,
        description="Short human status, e.g. 'waiting 40s — rate limited' or "
        "'auto-skipped after 2 min without an answer'",
    )
    wait_seconds: int | None = Field(
        default=None,
        description="While state is 'waiting': the current retry wait in whole seconds (rounded up); "
        "otherwise null",
        examples=[40, None],
    )
    skip_reason: Literal["user", "auto", "failures", "unavailable"] | None = Field(
        default=None, description='Why the provider was skipped (state == "skipped"), else null'
    )


class Job(BaseModel):
    job_id: str
    brand_key: str
    status: JobStatus
    message: str
    done: int
    total: int
    run_id: str | None = None
    error: str | None = None
    providers: list[ProviderProgress] = Field(default_factory=list)
    kind: Literal["analysis", "campaign", "source_check", "language_check", "website_check"] = Field(
        default="analysis",
        description='"analysis" = a tracking run; "campaign" = Campaign Studio drafting (copy + images); '
        '"source_check" = a Source Map check (questions asked with web search on); "language_check" = the same '
        'questions in English, Hindi and Marathi; "website_check" = the shop\'s own site',
    )
    campaign_id: str | None = Field(default=None, description='For kind "campaign": the campaign being drafted')
    trigger: Literal["manual", "schedule"] = Field(default="manual", description="What started a tracking run")


class ScheduleRequest(BaseModel):
    cadence: Literal["daily", "weekly"] = "weekly"
    weekday: int = Field(default=0, ge=0, le=6, description="0 = Monday to 6 = Sunday; ignored for a daily schedule")
    hour: int = Field(default=9, ge=0, le=23, description="Hour of the day in `timezone`")
    timezone: str = Field(default="Asia/Kolkata", max_length=64, description="IANA time zone name")
    providers: str = Field(default="auto", description='As for a run, but Anthropic is left out of "auto" and refused by name')
    samples: int = Field(default=3, ge=1, le=10, description="Times each question is asked per provider")
    enabled: bool = True


class ScheduleOut(BaseModel):
    brand_key: str
    enabled: bool
    cadence: Literal["daily", "weekly"]
    weekday: int
    hour: int
    timezone: str
    providers: str = Field(description='The choice as saved, e.g. "auto"')
    resolved_providers: list[str] = Field(description="The AIs that choice means right now; empty if unavailable")
    samples: int
    live: bool = Field(description="True when it asks real AIs, false for practice data")
    requests_per_run: int = Field(description="Questions x samples x AIs, without retries")
    next_run_at: str | None = Field(description="ISO time in UTC; null while disabled")
    last_due_at: str | None
    last_outcome: Literal["started", "skipped_busy", "skipped_providers", "skipped_quota"] | None = Field(
        description="What happened at the last due time"
    )
    last_job_id: str | None
    last_status: JobStatus | None = Field(description="Status of the last run it started, while the job is remembered")


class ScheduleDeleteResponse(BaseModel):
    brand_key: str
    deleted: bool


class CallOut(BaseModel):
    at: str
    purpose: str
    query_id: str | None
    sample: int | None
    attempt: int = Field(description="1 for the first request for this answer, 2 and up for retries")
    provider_id: str
    model: str | None = Field(description="The model version the provider reported (the one asked for, if it failed)")
    ok: bool
    error: str | None = Field(
        description='"rate_limited", "server_error", "rejected", "timeout", "network" or "bad_response"'
    )
    http_status: int | None
    latency_ms: int
    prompt_tokens: int | None
    completion_tokens: int | None
    total_tokens: int | None
    truncated: bool
    cost_usd: float | None = Field(description="At list price; null when the price or tokens are unknown")


class CallSummaryOut(BaseModel):
    provider_id: str
    label: str
    models: list[str]
    requests: int
    answered: int
    retries: int
    errors: dict[str, int]
    total_tokens: int
    cost_usd: float | None
    unpriced: int = Field(description="Answers with no known price, so not in cost_usd")
    median_latency_ms: int | None
    max_latency_ms: int | None


class RunCallsResponse(BaseModel):
    brand_key: str
    run_id: str
    summary: list[CallSummaryOut]
    calls: list[CallOut]


class SkipRequest(BaseModel):
    provider_id: str | None = Field(
        default=None,
        description="Provider to stop calling; null = skip every remaining call and score what was collected",
        examples=["groq", None],
    )


class HealthResponse(BaseModel):
    status: Literal["ok", "error"] = "ok"
    storage: Literal["postgresql", "files"] = "files"
    admin_locked: bool = False


class FreeTierOut(BaseModel):
    requests_per_day: int | None
    tokens_per_day: int | None
    note: str


class ProviderUsageOut(BaseModel):
    provider_id: str
    label: str
    runs: int
    calls: int
    failed: int
    truncated: int = Field(default=0, description="Answers cut off at the length cap (max_tokens)")
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    tokens_known_runs: int = Field(description="Runs whose token counts were recorded (older runs only have call counts)")
    calls_today: int
    tokens_today: int
    image_calls: int = Field(default=0, description="Campaign image requests; not part of `calls`")
    cost_usd: float | None = Field(default=None, description="List-price cost of `priced_answers` answers; not a bill")
    priced_answers: int = 0
    avg_latency_ms: int | None
    last_used_at: str | None
    free_tier: FreeTierOut | None


class ProviderInfoOut(BaseModel):
    provider_id: str
    label: str
    configured: bool
    model: str | None
    kind: Literal["live", "offline"]


TrendStatus = Literal[
    "insufficient_data", "no_change_detected", "change_detected", "no_clear_trend", "improving", "declining"
]


class TrendVerdict(BaseModel):
    """AC-8 / PRD §11.6: what may honestly be said about the score's movement, computed only
    over the latest comparable segment (same comparability key), admissible runs only.
    All scores and slopes are on the 0–100 composite scale."""

    status: TrendStatus = Field(
        description='"insufficient_data" (<2 comparable runs); 2–3 runs: "change_detected" / '
        '"no_change_detected" by CI overlap of the last two; 4+ runs: "improving" / "declining" only when '
        'the Theil–Sen slope\'s bootstrap CI excludes 0, else "no_clear_trend"'
    )
    method: Literal["none", "ci_overlap", "theil_sen"]
    direction: Literal["up", "down"] | None
    n_points: int = Field(description="Admissible runs in the latest comparable segment (the ones analysed)")
    n_excluded: int = Field(description="Inadmissible runs in that segment, left out")
    comparability_key: str | None
    first_run_id: str | None = None
    last_run_id: str | None = None
    previous_score: float | None = None
    previous_ci_low: float | None = None
    previous_ci_high: float | None = None
    latest_score: float | None = None
    latest_ci_low: float | None = None
    latest_ci_high: float | None = None
    delta: float | None = Field(default=None, description="latest_score - previous_score (ci_overlap only)")
    x_unit: Literal["day", "run"] | None = Field(
        default=None,
        description='"day" = days since the segment\'s first run; "run" = run index, used when runs are '
        "packed less than a day apart",
    )
    slope: float | None = Field(default=None, description="Theil–Sen slope, points per x_unit")
    slope_ci_low: float | None = None
    slope_ci_high: float | None = None
    slope_per_week: float | None = Field(default=None, description='slope × 7 (x_unit "day" only)')
    slope_per_week_ci_low: float | None = None
    slope_per_week_ci_high: float | None = None
    span_days: float | None = None
    bootstrap_iterations: int | None = None
    valid_resamples: int | None = None


BoardColumn = Literal["suggested", "saved", "in_progress", "done", "rejected"]


class BoardCardState(BaseModel):
    """Where one grouped suggestion sits on the recommendation board (PRD §11.4). Card keys
    are the frontend's stable suggestion-group key (`action|competitor_id`), which survives
    across runs, so they aren't part of this model — they're the `BoardState.cards` keys."""

    column: BoardColumn
    order: int = Field(description="Position within its column, ascending")
    updated_at: str = Field(description="ISO-8601 timestamp of the last move", examples=["2026-09-28T10:00:00+00:00"])


class BoardState(BaseModel):
    """`GET`/`PUT /brands/{brand_key}/board`. `cards` is `{}` when nothing has been saved
    yet. On `PUT`, `brand_key` here must match the path's brand_key (422 otherwise)."""

    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "brand_key": "gajanan_vada_pav",
                    "cards": {
                        "run_more_evidence|ashok_vada_pav": {
                            "column": "in_progress", "order": 0, "updated_at": "2026-09-28T10:00:00+00:00",
                        }
                    },
                }
            ]
        }
    )

    brand_key: str
    cards: dict[str, BoardCardState] = Field(default_factory=dict)


# --------------------------------------------------------------------------- snapshots
# Response models for GET /brands/{k}/snapshots/latest, /snapshots, /runs and
# /snapshots/{run_id}/observations. They mirror `normalize_snapshot`'s output exactly: every
# model allows extra keys (the payload is additive by contract), and the routes serialise with
# `response_model_exclude_unset=True`, so optional fields absent from a record stay absent.


class _OpenModel(BaseModel):
    model_config = ConfigDict(extra="allow")


class SamplingConfig(_OpenModel):
    temperature: float | None = None
    system_prompt: str | None = None
    samples_per_query: int


class ProviderCoverage(_OpenModel):
    provider_id: str
    coverage: float = Field(description="0–1 fraction")
    observation_count: int
    mentioned_count: int


class SnapshotAnalysis(_OpenModel):
    """Scales: `coverage` / `prominence` / `share_of_voice` are 0–1 fractions;
    `composite_score` / `ci_low` / `ci_high` are 0–100 points. The composite is renormalised
    over whichever components are defined (not null)."""

    coverage: float = Field(description="0–1; share of scored responses that mention the brand")
    prominence: float | None = Field(description="0–1; null when the brand is never mentioned")
    share_of_voice: float | None = Field(description="0–1; null when no response names the brand or a competitor")
    composite_score: float = Field(description="0–100 points")
    ci_low: float = Field(description="0–100 points (bootstrap 95% CI)")
    ci_high: float = Field(description="0–100 points (bootstrap 95% CI)")
    per_provider_coverage: list[ProviderCoverage]


class SnapshotGap(_OpenModel):
    gap_id: str
    gap_type: str
    evidence_refs: list[str]
    detail: dict[str, Any]
    is_inferred: bool


class SnapshotRecommendation(_OpenModel):
    recommendation_id: str
    gap_id: str = Field(description="Never null (PRD AC-7): every recommendation traces to a gap")
    action: str | None = None
    action_class: str | None = None
    priority: float | None = None
    delta_composite: float | None = None
    confidence: float | None = None
    effort: int | None = None
    reasoning: str | None = None
    evidence_refs: list[str] | None = None
    drafted_by: str | None = None
    evidence_count: int | None = Field(
        default=None,
        description="How many AI answers back the gap: the n in confidence = max(0.2, min(1, n/10))",
    )
    reasoning_key: str | None = Field(
        default=None,
        description="Translatable key of the finding sentence (backend/src/app/recommendation/REASONING_KEYS.md); "
        "absent on older records — fall back to `reasoning`",
    )
    reasoning_params: dict[str, str | int | float] | None = Field(
        default=None,
        description="Params for the finding sentence, plus `action_key` / `assumption_key` naming the other two",
    )


class SnapshotAdmission(_OpenModel):
    admissible: bool
    status: str
    reasons: list[str]
    query_coverage: float
    sample_completeness: float
    missing_query_ids: list[str]
    missing_providers: list[str]
    collection_span_days: int
    policy_version: str


class MentionCounts(_OpenModel):
    answers_mentioning: int
    answers_ranked_first: int


class MentionSummaryOut(_OpenModel):
    total_answers: int
    entities: dict[str, MentionCounts]


class EntityVisibility(_OpenModel):
    vi: float = Field(description="Visibility Index, 0–100: 100 × mean position weight over the answers")
    ci: list[float] | None = Field(default=None, description="95% cluster-bootstrap interval over questions")
    answers: int
    named: int = Field(description="Answers that named it")
    first: int = Field(description="Answers that put it first")
    presence: float = Field(description="0–1, named / answers")
    mean_weight_named: float | None = Field(description="0–1, mean position weight when named")


class MarketPosition(_OpenModel):
    rank: int
    of: int
    rank_low: int
    rank_high: int
    agreement: float | None = Field(description="Share of bootstrap resamples giving the same rank")


class SnapshotMetricsV2(_OpenModel):
    """Metrics v2 (docs/METRICS_v2.md), served without the per-cell sums."""

    metric_version: str
    metric_config_hash: str
    answers: int
    questions: int
    answer_rate: float = Field(description="0–1, answers that named an option (not a clarifying question / refusal)")
    self_id: str
    entities: dict[str, EntityVisibility]
    low_information: bool
    market_position: MarketPosition
    share_of_recommendations: dict[str, Any] | None
    head_to_head: dict[str, dict[str, Any]]
    question_reach: dict[str, int]
    per_question: dict[str, dict[str, Any]]
    per_provider: dict[str, dict[str, Any]]
    per_intent: dict[str, dict[str, Any]]
    mde_design: float | None = Field(description="Optimistic smallest detectable change for a rerun, VI points")
    rescored: bool | None = Field(default=None, description="Recomputed from stored answers with today's competitors")
    overlap_with_previous: float | None = None


class MatchedComparison(_OpenModel):
    entity_id: str
    matched_cells: int
    overlap: float
    questions: int
    vi_before: float | None
    vi_after: float | None
    delta: float | None
    ci95: list[float] | None
    ci80: list[float] | None
    mde: float | None
    verdict: Literal[
        "rose_after", "leaning_up", "no_detectable_change", "leaning_down", "fell_after", "insufficient_data",
        "not_named",
    ]


class TrendVerdictV2(_OpenModel):
    status: str = Field(description="A matched verdict (2–3 runs) or improving / declining / no_clear_trend")
    method: Literal["none", "matched", "question_slopes"]
    direction: Literal["up", "down"] | None
    n_points: int
    segment_run_ids: list[str]
    comparison: MatchedComparison | None = None
    slope: dict[str, Any] | None = None


class CompareResponse(_OpenModel):
    brand_key: str
    from_run: str
    to_run: str
    self: MatchedComparison
    competitors: dict[str, dict[str, Any]]
    market_drift: float | None = Field(description="Mean change in competitors' VI on the same cells")


class ImpactEvaluation(_OpenModel):
    ledger_id: str | None
    status: str = Field(
        description="waiting (no run since) | no_baseline | insufficient_data | confounded | rose_after | "
        "leaning_up | no_detectable_change | leaning_down | fell_after | not_named | baseline_reused (up, but the "
        "run before the action is the one that found the gap)"
    )
    pre_run_id: str | None
    post_run_id: str | None
    basis: Literal["targeted", "overall"] | None = Field(
        default=None, description="overall when the targeted questions were too few for a verdict"
    )
    baseline: Literal["fresh", "reused", "unknown"] | None = Field(
        default=None, description="reused: the run before the action is the one that first found its gap"
    )
    primary: MatchedComparison | None = None
    latest_reading: dict[str, Any] | None = Field(
        default=None, description="The newest run's change, when it isn't the one judged. Not a verdict"
    )
    scope_share: float | None = None
    measured_overall: float | None = Field(default=None, description="Scoped change x scope share, overall VI points")
    untargeted: dict[str, Any] | None = None
    market_drift: float | None = None
    placebo: dict[str, Any] | None = None
    confounded_by: list[str] | None = None
    prediction_check: dict[str, Any] | None = None


class ImpactEntry(_OpenModel):
    ledger_id: str
    suggestion_key: str
    action: str
    competitor_id: str | None
    gap_ids: list[str]
    scopes: list[dict[str, Any]]
    done_at: str
    closed_at: str | None
    source: str
    campaign_id: str | None
    pre_run_id: str | None
    prediction: dict[str, Any]
    experiment_id: str | None = Field(default=None, description="The planned experiment that tests this fix, if any")
    evaluation: ImpactEvaluation


class ExperimentRequest(BaseModel):
    surface: Literal["answers", "web"] = Field(description="answers: normal runs. web: source checks, a separate number")
    recommendation_id: str
    targets: list[str] | None = Field(default=None, max_length=60, description="Question keys; null for the proposed ones")
    baseline_checks: int = Field(default=3, ge=1, le=6)
    followup_checks: int = Field(default=3, ge=1, le=6)
    wait_days: int | None = Field(
        default=None, ge=0, le=90, description="Days after the fix before a check counts; null: 14, or 0 on practice data"
    )
    check_every_days: int = Field(default=7, ge=1, le=30, description="Web only; runs follow the brand's schedule")


class ExperimentQuestion(BaseModel):
    key: str
    text: str
    intent_type: str
    in_gap: bool = Field(description="The fix's gap is about this question")
    target: bool


class PlannedMde(BaseModel):
    value: float | None = Field(description="VI points; null when past checks give nothing to estimate it from")
    method: Literal["history", "within_check"] | None = Field(description="within_check ignores drift, so it is optimistic")


class ExperimentPlan(_OpenModel):
    surface: Literal["answers", "web"]
    action: str
    competitor_id: str | None
    recommendation_id: str
    gap_id: str
    page: dict[str, Any] | None
    targets: list[str]
    comparison: list[str]
    questions: list[ExperimentQuestion]
    providers: list[str]
    live: bool
    samples: int
    baseline_checks: int
    followup_checks: int
    wait_days: int
    check_every_days: int
    followup_days: int = Field(description="Days after the wait until the deadline")
    planned_mde: PlannedMde
    requests: int = Field(description="AI requests for all planned checks, without retries")


class ExperimentResult(_OpenModel):
    verdict: str = Field(description="As in ImpactEvaluation.status, or insufficient_data with a `reason`")
    reason: Literal["no_checks", "model_changed", "too_few_matches"] | None
    clear: bool = Field(description="The change and its difference from the comparison questions both exclude 0")
    everything_moved: bool = Field(description="The comparison questions moved the same way")
    primary: MatchedComparison | None
    comparison: dict[str, Any] | None
    difference: float | None
    difference_ci95: list[float] | None
    confounded_by: list[str]
    dropped_providers: list[str]
    decided_at: str


class ExperimentState(_OpenModel):
    phase: Literal["baseline", "ready", "waiting", "followup", "decided", "stopped"]
    reason: Literal["owner", "fix_undone", "no_baseline"] | None
    baseline_ids: list[str]
    followup_ids: list[str]
    done_at: str | None
    wait_until: str | None
    deadline: str | None
    result: ExperimentResult | None


class ExperimentOut(ExperimentPlan):
    experiment_id: str
    locked_at: str
    stopped_at: str | None
    questions_missing: int = Field(description="Locked questions the next check would not ask (edited or turned off)")
    state: ExperimentState


class BriefItem(_OpenModel):
    kind: str


class BriefOut(BaseModel):
    brand_key: str
    generated_at: str
    run_id: str | None
    data_origin: str | None
    changed: list[BriefItem]
    wrong: list[BriefItem]
    next: BriefItem


class ImpactResponse(_OpenModel):
    brand_key: str
    entries: list[ImpactEntry]
    priors: dict[str, dict[str, float]]


class Snapshot(_OpenModel):
    """One tracking run, without its raw observations (CONTRACT §5)."""

    brand_key: str
    brand: str
    run_id: str
    status: str = Field(examples=["completed", "partial"])
    data_origin: str = Field(examples=["live", "synthetic", "replay"])
    providers: list[str]
    comparability_key: str
    collection_started_at: str
    collection_completed_at: str
    collection_span_days: int
    query_set_content_hash: str
    query_set_template_version: str
    sampling_config: SamplingConfig
    observation_count: int
    unscored_observation_count: int
    mentioned_count: int
    cluster_count: int
    analysis_result: SnapshotAnalysis
    gaps: list[SnapshotGap]
    recommendations: list[SnapshotRecommendation]
    recommendation_status: Literal["ok", "failed"] = Field(
        default="ok",
        description='"failed" when drafting recommendations crashed: the run and its scores are fine, '
        "`recommendations` is empty for that reason (not because nothing was found). Older records: \"ok\"",
    )
    recommendation_error: str | None = Field(
        default=None, description="Short, safe failure summary (exception type + first line) when failed"
    )
    recommendations_total: int | None = Field(
        default=None,
        description="Valid recommendations before the engine's cap; more than len(recommendations) when capped",
    )
    admission: SnapshotAdmission
    entities: dict[str, str]
    mention_summary: MentionSummaryOut
    trend_verdict: TrendVerdict | None = Field(
        default=None, description="Only on the newest snapshot of a list (and on /snapshots/latest)"
    )
    metrics_v2: SnapshotMetricsV2 | None = Field(
        default=None, description="Visibility Index metrics; absent when the run has no stored answers"
    )
    trend_verdict_v2: TrendVerdictV2 | None = Field(default=None, description="Only on the newest snapshot")


class ObservationMention(_OpenModel):
    entity_id: str
    entity_kind: str
    rank: int | None = None
    is_passing_mention: bool | None = None
    char_start: int | None = None
    char_end: int | None = None


class Observation(_OpenModel):
    observation_id: str
    provider_id: str
    query_id: str
    query_text: str
    intent_type: str | None
    model_version: str | None
    response_text: str
    mentions: list[ObservationMention]
    scored: bool = Field(description="False for brand-named questions: shown, never scored")


class ObservationsResponse(_OpenModel):
    """`GET /brands/{brand_key}/snapshots/{run_id}/observations` — the evidence behind every gap."""

    brand_key: str
    run_id: str
    entities: dict[str, str]
    raw_observations: list[Observation]


# --------------------------------------------------------------------------- Campaign Studio
# Mirrors app.distribution.types field-for-field (PRD §11.5 / AC-10); the frontend mirrors these in
# src/api/types.ts.

ChannelIdLit = Literal["facebook_page", "instagram", "x", "linkedin", "google_business", "whatsapp", "export", "sandbox"]
ImageFormatLit = Literal["square", "portrait", "landscape", "story", "gbp"]
CampaignStatusLit = Literal["generating", "ready", "approved", "published", "partially_published", "failed"]
DeliverableKindLit = Literal[
    "social_post", "article", "faq", "profile_copy", "video_script", "review_request", "listing",
    "outreach_email", "community_answer",
]


class ChannelStatusOut(BaseModel):
    channel: ChannelIdLit
    label: str
    mode: Literal["connected", "export_only", "disabled"] = Field(
        description="connected: can publish now · export_only: no credentials / no API (copy + download) · "
        "disabled: turned off in config"
    )
    detail: str = ""
    quota_remaining: int | None = Field(default=None, description="X free-tier posts left this month, when known")


class AssetOut(BaseModel):
    asset_id: str
    format: ImageFormatLit
    path: str = Field(description='Relative to the media root, served at GET /media/{path}, e.g. "cmp-…/ab12.png"')
    provider: str = Field(examples=["gemini", "cloudflare", "template"])
    prompt: str
    seed: int | None = None
    overlay_text: str | None = None
    created_at: str = ""


class VariantOut(BaseModel):
    channel: ChannelIdLit
    text: str
    hashtags: list[str] = Field(default_factory=list)
    link: str | None = None
    asset_id: str | None = None
    alt_text: str | None = None
    enabled: bool = True
    approved_hash: str | None = Field(default=None, description="Content hash at approval; null = not approved")
    issues: list[str] = Field(default_factory=list, description="Validation problems (too long, unsupported claim…)")


class DeliverableOut(BaseModel):
    kind: DeliverableKindLit
    title: str
    body: str = Field(description="Markdown")
    extra: dict[str, str] = Field(default_factory=dict, description='e.g. {"jsonld": "..."} for an FAQ')


class DistributionEventOut(BaseModel):
    event_id: str
    campaign_id: str
    recommendation_id: str
    channel: ChannelIdLit
    outcome: Literal["published", "failed", "exported", "blocked"] = Field(
        description="blocked = refused before sending (approval gate, validation, admin token)"
    )
    at: str
    external_url: str | None = None
    external_id: str | None = None
    error: str | None = None
    content_hash: str | None = Field(default=None, description="Hash of exactly what was (or would have been) sent")
    note: str | None = Field(
        default=None,
        description="What actually happened, in plain words — e.g. WhatsApp: a share link, nothing sent; "
        "exported: not posted, no account connected",
    )


class CampaignOut(BaseModel):
    """A recommendation turned into a campaign. Every campaign keeps its recommendation_id and a
    non-empty gap_id (AC-7); `events` logs every publish attempt, blocked ones included (AC-10)."""

    campaign_id: str
    brand_key: str
    recommendation_id: str
    gap_id: str = Field(min_length=1, description="Never empty (PRD AC-7)")
    action: str
    suggestion_key: str = Field(description="Board card key `action|competitor_id`")
    status: CampaignStatusLit
    created_at: str
    updated_at: str
    headline: str = ""
    variants: list[VariantOut] = Field(default_factory=list)
    assets: list[AssetOut] = Field(default_factory=list)
    deliverables: list[DeliverableOut] = Field(default_factory=list)
    events: list[DistributionEventOut] = Field(default_factory=list)
    drafted_by: str = Field(default="", examples=["template", "gemini:gemini-3.1-flash-lite"])
    approved_at: str | None = None
    job_id: str | None = None


# --------------------------------------------------------------------------- languages and website


class TranslationIn(BaseModel):
    text: str = Field(default="", max_length=1000)
    source: Literal["ai_draft", "owner"] = "owner"
    approved: bool = Field(default=False, description="Someone who speaks the language has read it")


class TranslationOut(TranslationIn):
    pass


class LanguageQuestionOut(BaseModel):
    concept_id: str = Field(description="Belongs to this exact English text: edit the English and it changes")
    intent_type: str
    en: str
    hi: TranslationOut
    mr: TranslationOut
    problem: Literal["missing", "names_brand"] | None = Field(description="Why it is left out of the next check; null when ready")


class EntityNamesOut(BaseModel):
    entity_id: str
    label: str
    names: list[str] = Field(description="Its names in Devanagari letters")


class TranslationsIn(BaseModel):
    concept_id: str
    hi: TranslationIn
    mr: TranslationIn


class EntityNamesIn(BaseModel):
    entity_id: str
    names: list[str] = Field(max_length=20)


class LanguageSetupRequest(BaseModel):
    """Whole lists: what is left out is removed."""

    names: list[EntityNamesIn] = Field(max_length=50)
    translations: list[TranslationsIn] = Field(max_length=100)


class LanguageSetupOut(BaseModel):
    questions: list[LanguageQuestionOut]
    names: list[EntityNamesOut]
    ready_count: int = Field(description="Questions the next check asks, in each of the three languages")
    unapproved_count: int = Field(description="Hindi and Marathi versions among them that nobody has approved yet")
    updated_at: str | None


class TranslationDraftOut(BaseModel):
    """Suggestions only; nothing is saved."""

    translations: list[TranslationsIn]
    names: list[EntityNamesIn]


class LanguageServiceOut(BaseModel):
    provider_id: str
    label: str
    configured: bool
    live: bool


class LanguageCountOut(BaseModel):
    answers: int = Field(description="Answers that could name it (its name was not in the question)")
    named: int
    share: float | None
    ci95: list[float] = Field(description="95% range of `share` (Wilson, n = questions)")


class LanguageResultOut(BaseModel):
    answers: int
    questions: int
    entities: dict[str, LanguageCountOut]
    in_another_language: int = Field(description="Answers written in a different language than the question")
    cut_short: int


class QuestionPairOut(BaseModel):
    concept_id: str
    base: float
    language: float


class LanguageContrastOut(BaseModel):
    language: Literal["hi", "mr"]
    base: Literal["en"]
    level: float = Field(description="Confidence level of `ci` in percent: 97.5 each, so both hold together at 95")
    visibility_base: float | None
    visibility: float | None
    questions: int = Field(description="Questions answered in both languages by the same AI model")
    delta: float | None = Field(description="Visibility in this language minus English, in points")
    sd: float | None
    ci: list[float] | None
    mde: float | None = Field(description="Smallest difference this check could detect 80% of the time")
    verdict: Literal["lower", "higher", "no_clear_difference", "not_named", "insufficient_data", "not_validated"] = Field(
        description='"not_validated": real answers in a language where we have not yet measured how well names are found'
    )
    per_question: list[QuestionPairOut]


class LanguageCheckQuestionOut(BaseModel):
    concept_id: str
    texts: dict[str, str]
    unapproved: list[str]


class LanguageCheckOut(_OpenModel):
    check_id: str
    brand_key: str
    created_at: str
    completed_at: str
    status: Literal["completed", "partial"]
    stopped_early: str | None
    data_origin: Literal["live", "synthetic"]
    provider_id: str
    provider_label: str
    model_versions: list[str]
    samples: int
    entities: dict[str, str]
    questions: list[LanguageCheckQuestionOut]
    counts: dict[str, int]
    languages: dict[str, LanguageResultOut]
    contrasts: list[LanguageContrastOut]


class CheckSummary(BaseModel):
    check_id: str
    created_at: str
    data_origin: Literal["live", "synthetic"]


class LanguageGapResponse(BaseModel):
    setup: LanguageSetupOut
    services: list[LanguageServiceOut]
    can_draft: bool = Field(description="An AI key for drafting missing translations is set")
    check: LanguageCheckOut | None = Field(description="The check asked for, else the newest; null before the first one")
    checks: list[CheckSummary] = Field(description="Every stored check, newest first")


class LanguageCheckRequest(BaseModel):
    provider_id: str = Field(default="synthetic")
    samples: int = Field(default=1, ge=1, le=3, description="Times each question is asked in each language")


class LanguageAnswerOut(Observation):
    language: Literal["en", "hi", "mr"]
    concept_id: str


class WebsiteFindingOut(BaseModel):
    check: Literal[
        "reachable", "https", "crawlers_search", "crawlers_user", "crawlers_grounding", "crawlers_training", "indexing",
        "text", "name", "address", "hours", "markup", "markup_facts", "faq",
    ]
    status: Literal["ok", "problem", "warning", "info", "unknown"]
    detail: dict[str, Any]


class CrawlerOut(BaseModel):
    token: str = Field(description="Its name in robots.txt")
    owner: str
    purpose: Literal["search", "user", "grounding", "training"]
    allowed: bool | None = Field(description="Whether robots.txt lets it read the page; null when robots.txt could not be read")


class WebsitePageOut(BaseModel):
    url: str
    status: str
    http_status: int | None


class WebsiteCheckOut(_OpenModel):
    check_id: str
    brand_key: str
    created_at: str
    data_origin: Literal["live", "synthetic"]
    url: str = Field(description="The address asked for")
    final_url: str
    robots_state: Literal["found", "missing", "unreachable", "blocked"]
    crawlers: list[CrawlerOut]
    pages: list[WebsitePageOut]
    findings: list[WebsiteFindingOut]


class FaqCodeOut(BaseModel):
    language: Literal["en", "hi", "mr"]
    html: str = Field(description="Ordinary text for the page")
    json_ld: str = Field(description="The same questions for machines, as a <script> block")
    native_checked: bool = Field(description="False: nobody who speaks the language has read the wording yet")


class SiteCodeOut(BaseModel):
    business: str | None = Field(description="LocalBusiness JSON-LD; null until a fact is confirmed")
    faqs: list[FaqCodeOut]
    missing_facts: list[Literal["address", "hours", "closed_days", "prices", "services"]]


class WebsiteResponse(BaseModel):
    check: WebsiteCheckOut | None
    checks: list[CheckSummary]
    code: SiteCodeOut
    last_url: str | None = Field(description="The address of the last real check")


class WebsiteCheckRequest(BaseModel):
    url: str | None = Field(default=None, max_length=2000, description="Leave out for a made-up practice site")


# --------------------------------------------------------------------------- Source Map


class SourceServiceOut(BaseModel):
    provider_id: str
    label: str
    configured: bool = Field(description="Every key it needs is set")
    live: bool = Field(description="False for the made-up practice data")
    tested: bool = Field(description="False: we have not yet compared a real answer from it with how the app reads it")


class SourceCheckRequest(BaseModel):
    provider_id: str = Field(default="demo", description="A service id from `GET /source-services`")
    samples: int = Field(default=1, ge=1, le=3, description="Times each question is asked")


class SourcePageOut(_OpenModel):
    page_id: str
    url: str
    title: str
    influence: float = Field(description="0–1: share of a question's answers that cite the page, averaged over questions")
    ci95: list[float] = Field(description="95% range of `influence` (Wilson, n = questions)")
    questions_cited: int
    question_count: int
    observation_ids: list[str] = Field(description="The answers that cite it")
    best_place: int = Field(description="Best place in the ranking its range allows; `worst_place` is the other end")
    worst_place: int
    status: Literal["names_you", "gap", "seen_once", "rival_page", "names_nobody", "partly_read", "unread"]
    names_brand: bool
    competitor_ids: list[str]
    read_status: Literal["ok", "robots", "blocked", "unsupported", "failed", "not_read"]
    http_status: int | None = None
    excerpt: str = ""
    gap_id: str | None = Field(description="Set exactly when `status` is \"gap\"")
    recommendation_id: str | None = Field(description="Pass to `POST /brands/{brand_key}/campaigns` to start fixing it")


class SourceCheckOut(_OpenModel):
    check_id: str
    brand_key: str
    created_at: str
    completed_at: str
    status: Literal["completed", "partial"]
    stopped_early: str | None
    data_origin: Literal["live", "synthetic"]
    provider_id: str
    provider_label: str
    provider_tested: bool
    model_versions: list[str]
    samples: int
    counts: dict[str, int]
    entities: dict[str, str]
    pages: list[SourcePageOut]


class SourceCheckSummary(BaseModel):
    check_id: str
    created_at: str
    data_origin: Literal["live", "synthetic"]
    provider_label: str


class SourceMapResponse(BaseModel):
    check: SourceCheckOut | None = Field(description="The check asked for, else the newest; null before the first one")
    checks: list[SourceCheckSummary] = Field(description="Every stored check, newest first")
    question_count: int = Field(description="Questions the next check would ask")


class CitationOut(BaseModel):
    page_id: str
    url: str
    title: str
    start: int | None = Field(description="Where in `response_text` the page is cited; null when the service gave no position")
    end: int | None


class WrongFactOut(BaseModel):
    fact: str = Field(description="Same keys as `FactCheck.fact`")
    said: str = Field(description="The statement that conflicts with what the owner confirmed")
    start: int = Field(description="The sentence or list item it comes from, as a span of `response_text`")
    end: int


class SourceAnswerOut(Observation):
    citations: list[CitationOut]
    wrong_facts: list[WrongFactOut] = Field(description="Checked against today's confirmed facts; empty when none are confirmed")
    searches: int
    unmapped_markers: int = Field(description="Citation marks that lead to no page address")


class CreateCampaignRequest(BaseModel):
    recommendation_id: str = Field(min_length=1, examples=["rec-1a2b3c4d5e"])


class CreateCampaignResponse(BaseModel):
    campaign: CampaignOut
    job: Job


class VariantPatch(BaseModel):
    """Only the fields present are changed. Changing an approved variant revokes the approval."""

    text: str | None = Field(default=None, max_length=70_000)
    hashtags: list[str] | None = Field(default=None, max_length=30)
    link: str | None = Field(default=None, max_length=2_000)
    enabled: bool | None = None
    asset_id: str | None = None
    alt_text: str | None = Field(default=None, max_length=1_000)


class DeliverablePatch(BaseModel):
    title: str | None = Field(default=None, max_length=300)
    body: str | None = Field(default=None, max_length=100_000)


class RegenerateImageRequest(BaseModel):
    format: ImageFormatLit
    prompt: str | None = Field(default=None, max_length=2_000, description="Scene description; omit to reuse the current one")
    style: str | None = Field(default=None, max_length=200, examples=["photo", "vibrant", "minimal", "festive"])
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)
    overlay_text: str | None = Field(
        default=None, max_length=48, description="Words drawn on the picture; omit or leave blank to keep the current ones"
    )


class PublishRequest(BaseModel):
    channels: list[ChannelIdLit] = Field(min_length=1)


class PreflightOut(BaseModel):
    """Dry run of one channel's publish: nothing is contacted, logged or changed."""

    channel: ChannelIdLit
    action: Literal["publish", "export", "blocked"] = Field(
        description="publish: would post now · export: nothing would be sent (share link / export pack) · "
        "blocked: would be refused, see detail"
    )
    detail: str = ""
    image_url: str | None = Field(default=None, description="The public image URL a platform would fetch, when there is one")
    has_image: bool = False


class CampaignDeleteResponse(BaseModel):
    campaign_id: str
    deleted: bool = True


# --- per-brand connected accounts (Details → Connected accounts) -------------------------------
# Mirrors AccountStatus in app/distribution/types.py and src/api/types.ts. Never carries a secret.

AccountChannelLit = Literal["facebook_page", "instagram", "x", "linkedin", "google_business", "whatsapp"]


class AccountStatusOut(BaseModel):
    channel: ChannelIdLit
    state: Literal["connected", "not_connected", "needs_setup", "pending_approval", "expired"] = Field(
        description="connected: usable now · not_connected: nothing stored and no .env fallback · needs_setup: the "
        "platform's OAuth app keys aren't configured (manual entry still works) · pending_approval: platform API "
        "access not granted yet (Google Business) · expired: the stored token expired and can't be refreshed"
    )
    method: Literal["oauth", "manual", "env"] | None = Field(
        default=None, description="How it's connected; env = the server's global .env credentials (no brand account)"
    )
    account_name: str | None = None
    account_id: str | None = None
    connected_at: str | None = None
    expires_at: str | None = None
    oauth_available: bool = Field(default=False, description="The Connect button can be used")
    manual_fields: list[str] = Field(default_factory=list, description="Field names the manual form needs")
    detail: str = ""


class ManualAccountRequest(BaseModel):
    """Manual connection: field name → value (see AccountStatus.manual_fields). Values are stored
    encrypted and never returned."""

    fields: dict[str, str] = Field(
        examples=[{"page_id": "1234567890", "page_token": "EAAB..."}], max_length=8
    )


class AccountTestResponse(BaseModel):
    ok: bool
    detail: str


class OAuthStartRequest(BaseModel):
    return_to: str | None = Field(
        default=None,
        max_length=200,
        description="App path to come back to, must start with /brands/{brand_key}/ (default /brands/{brand_key}/details)",
    )


class OAuthStartResponse(BaseModel):
    authorize_url: str


class AccountChoiceOut(BaseModel):
    id: str
    name: str
    kind: str = Field(description="page · instagram · member · organization · location · user")


class AccountChooseRequest(BaseModel):
    id: str = Field(min_length=1, max_length=300)
