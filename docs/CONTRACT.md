# MVP integration contract (demo-readiness)

This is the single source of truth that lets the backend, the API and the frontend be built in parallel. Every module
listed here must exist with exactly these names and signatures. Keep the pure/impure split from CLAUDE.md:

- Scorer, gap detection and recommendation priority are pure. They do no I/O and make no LLM calls.
- Only the optional recommendation *drafter* may call an LLM.
- Every recommendation has a non-null `gap_id` (AC-7).
- Metrics are computed over the unprompted subset only.

## 1. Bring-your-own-model providers — `app/collection/`

Every provider implements the existing `LLMProvider` protocol (`app/collection/types.py`). Keys come only from env vars
(or the repo-root `.env.local` / `.env`) and are never logged or returned by the API.

| provider id   | env vars (key / model override)                          | notes                                    |
|---------------|----------------------------------------------------------|------------------------------------------|
| `gemini`      | `GEMINI_API_KEY` / `GEMINI_MODEL`                        | key sent as `x-goog-api-key` header      |
| `openai`      | `OPENAI_API_KEY` / `OPENAI_MODEL` (`OPENAI_BASE_URL`)    | OpenAI-compatible chat-completions       |
| `groq`        | `GROQ_API_KEY` / `GROQ_MODEL`                            | OpenAI-compatible, fixed base URL        |
| `openrouter`  | `OPENROUTER_API_KEY` / `OPENROUTER_MODEL`                | OpenAI-compatible, fixed base URL        |
| `anthropic`   | `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL`                  | Messages API via httpx                   |
| `ollama`      | `OLLAMA_BASE_URL` / `OLLAMA_MODEL`                       | local models; no key                     |
| `custom`      | `CUSTOM_LLM_BASE_URL`, `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_MODEL` | any OpenAI-compatible endpoint    |
| `synthetic`   | none                                                     | deterministic offline demo generator     |
| `replay`      | none                                                     | replays recorded real responses          |

`app/collection/registry.py`:

```python
@dataclass(frozen=True)
class ProviderInfo:
    provider_id: str
    label: str
    configured: bool        # key/base-url present (synthetic/replay: always True)
    model: str | None       # model that will be used; never the key
    kind: Literal["live", "offline"]

def available_providers() -> list[ProviderInfo]
def resolve_provider_ids(spec: str) -> list[str]
    # "auto" -> every configured live provider; if none are configured -> ["synthetic"]
    # "gemini,groq" -> that list (ValueError if a live one isn't configured)
def build_provider(provider_id: str, *, brand: "BrandConfig | None" = None, round: int = 1) -> LLMProvider
```

Retry/backoff for 429, 5xx and timeouts lives in `app/collection/retry.py::query_with_retry(provider, prompt, params) -> CollectionResult`.
It makes up to 4 attempts with capped exponential backoff and jitter. A numeric `Retry-After` header (capped at 60s)
wins over the computed backoff. Other errors are not retried.

Adapters must put keys only in request headers, never in the URL. httpx includes the URL in `HTTPStatusError`
messages, and those messages reach job progress, the API and the UI.

Every request to a hosted model goes through `app/collection/trace.py` (`traced_query`, `record`) into the request log
with its purpose (`run`, `campaign_copy`, `campaign_image`, `source_check`, `language_check`, `translation`,
`setup_check`, `limit_check`).

**Tracing** (`app/tracing.py`, optional `tracing` extra) is apart from that log. With `TRACING_ENDPOINT` unset, every
function does nothing. Set, spans go by OTLP/HTTP to `<address>/v1/traces`: `run`, `run.recover`, `collect`,
`ai.request` (made from each request-log record), `check.source` / `check.language` / `check.website`, `analysis.*`,
`recommendation` and `store`. The rules:

- Spans go around `app/analysis/`, never inside it.
- Only the attributes in `tracing._ALLOWED` are sent, and text values only when they are short identifiers.
- A failure is a short code. No error text, traceback or event is recorded.
- No automatic instrumentation of web requests: it records full addresses.
- A tracing failure never fails a run, and daily limits are counted from the request log only.

## 2. Brands — `app/brands/registry.py`

```python
@dataclass(frozen=True)
class BrandConfig:
    brand_key: str
    params: BrandParams                      # app.querysets.templates.BrandParams
    self_aliases: tuple[str, ...]
    competitors: dict[str, tuple[str, ...]]  # competitor entity_id -> aliases (first = display name)
    is_pilot: bool

    def alias_table(self) -> tuple[EntityAlias, ...]   # self entity id is "self"
    def competitor_ids(self) -> frozenset[str]

def list_brands() -> list[BrandConfig]        # pilots + user-created (DATA_DIR/brands.json)
def get_brand(brand_key: str) -> BrandConfig  # KeyError if unknown
def create_brand(spec: dict) -> BrandConfig   # validates (AC-1), persists, returns; ValueError on bad input
```

Create-brand spec (also the `POST /brands` body):
`{name, category, cities: [..], audiences: [..], competitors: [..names..], aliases: [..optional..], jobs_to_be_done: [..optional..], use_cases: [..optional..], tasks: [..optional..]}`.
Each list holds at most 10 entries (competitors: 10) of at most 120 characters.

How the lists turn into **scored** questions (templates §3.3, each capped, no repeats): `audiences` (up to 4),
`jobs_to_be_done` (up to 4), `competitors` (up to 3), `cities` (up to 3), `tasks` (up to 3), plus 3 fixed attribute
questions. An empty `audiences`/`jobs_to_be_done`/`tasks` falls back to one generic entry. So name + category + one
city gives 7 scored questions; 2 audiences + 3 jobs + 2 competitors + 2 cities gives 13. `use_cases` only feed the
brand-named "is X good for …" questions, which are listed (disabled) but never scored.

The pilots are `gajanan_vada_pav`, `va_mayekar_opticians` and `perfume_pilot`. The perfume brand's real name isn't in the
docs yet, so it uses the placeholder display name "Local Perfume Brand".

## 3. Data store — `app/tracking/store.py`

With `DATABASE_URL` set, brands and their documents (questions, board, facts, rival choices: `app/brands/documents.py`),
runs with their answers, jobs, schedules, impact events and the AI request log are in
PostgreSQL (`app/db/`); without it they are files under `DATA_DIR`. Callers use the functions below and never need to know
which. All SQL is in `app/db/tables.py`; each store checks `db.enabled()`. Records are stored as `json`, not `jsonb`, so a
run reads back exactly as written and its bundle still verifies. Schema changes are new Alembic files in
`app/db/migrations/versions/`; an applied one is never edited.

In file mode:

`DATA_DIR = Path(os.environ.get("DATA_DIR", <backend>/data))`, with snapshots in `DATA_DIR/tracking/<brand_key>.jsonl`.

```python
def append_snapshot(record: dict) -> None
def load_snapshots(brand_key: str) -> list[dict]     # oldest first; [] if none
def get_snapshot(brand_key: str, run_id: str) -> dict | None
def brand_keys_with_data() -> set[str]
```

## 4. Pipeline — `app/pipeline/runner.py` (used by the CLI and the API)

```python
ProgressFn = Callable[[str, int, int], None]   # (message, done, total)
ProviderFn = Callable[[dict], None]            # ProviderProgress payload (§7)
SkipFn = Callable[[str], bool]                 # provider_id -> True to stop calling that provider

def run_pipeline(brand_key: str, *, providers: str = "auto", samples: int = 3,
                 round: int | None = None, record: bool = False,
                 on_progress: ProgressFn | None = None,
                 should_skip: SkipFn | None = None,
                 on_provider: ProviderFn | None = None) -> dict
```

Pipeline steps:
1. Brand config → `generate_draft` / `freeze`.
2. Keep the unprompted queries only.
3. For each provider × query × sample, `query_with_retry`.
4. `detect_mentions` → `Observation`.
5. `score` → `detect_gaps` → `recommend`.
6. `build_snapshot` → `append_snapshot` → return the record.

A provider or sample failure never kills the run (AC-9). After 3 consecutive failed calls, a provider's remaining
calls are skipped: each failure has already used up its retries, so an exhausted quota would otherwise stall the run. It marks `status="partial"` and lists the provider under
`admission.missing_providers`. `record=True` writes live responses to the replay cache at
`DATA_DIR/replay/<brand_key>.json`.

**Skipping.** `query_with_retry(..., should_stop=, on_wait=)` (`app/collection/retry.py`) waits in ≤0.5 s slices
and raises `Skipped` as soon as `should_stop()` is true, so a provider can be abandoned in the middle of a
Retry-After wait; `on_wait(seconds, reason)` is called before each wait (`reason` is `rate limited`,
`provider error 503` or `timed out`). The runner polls `should_skip(provider_id)` before every call and during
every wait. A provider stops early, keeping the answers it already has, when:

- `should_skip` returns true (user pressed **Skip**, or **Finish now** which skips every provider): message
  `Groq skipped — continuing with the answers collected so far`;
- it has gone `AUTO_SKIP_AFTER_SECONDS = 120` without a successful answer (measured from its last success or its
  start) while failing or waiting: `Groq auto-skipped: no answer for 2 minutes (rate limited)`;
- 3 consecutive calls failed (rule above).

A skipped provider's remaining planned calls count as done, so `done` still reaches `total`. If it produced no
answers it lands in `admission.missing_providers` and the run is `partial`. If nothing scored was collected and a
provider was skipped on request, the run raises `RuntimeError("No answers were collected before the run was
skipped")` (the job fails). Waits are announced as `Groq rate limited — waiting 40s before retrying (question 4 of 20)`.
`on_provider` receives the ProviderProgress payload (§7) whenever a provider's state or counts change.

## 5. Snapshot record — the JSONL line, the API response and the frontend `Snapshot` type

```jsonc
{
  "brand_key": "gajanan_vada_pav", "brand": "Gajanan Vada Pav",
  "run_id": "uuid4", "status": "completed" | "partial",
  "data_origin": "live" | "synthetic" | "replay",
  "providers": ["gemini"],
  "comparability_key": "sha256(query_set_content_hash|sampling_config|sorted model versions)[:16]",
  "collection_started_at": "iso", "collection_completed_at": "iso", "collection_span_days": 0,
  "query_set_content_hash": "...", "query_set_template_version": "v1",
  "sampling_config": {"temperature": null, "system_prompt": null, "samples_per_query": 3},
  "observation_count": 51, "unscored_observation_count": 0, "mentioned_count": 12, "cluster_count": 17,
  "mention_summary": {"total_answers": 51,
                      "entities": {"self": {"answers_mentioning": 12, "answers_ranked_first": 4},
                                   "<competitor_id>": {"answers_mentioning": 30, "answers_ranked_first": 19}}},
  "analysis_result": {"coverage", "prominence", "share_of_voice", "composite_score", "ci_low", "ci_high",
                      "per_provider_coverage": [{"provider_id","coverage","observation_count","mentioned_count"}]},
  "gaps": [{"gap_id": "gap-<sha1[:10]>", "gap_type", "evidence_refs": [...], "detail": {...}, "is_inferred": false}],
  "recommendations": [{"recommendation_id", "gap_id", "action", "action_class", "priority", "delta_composite",
                       "confidence", "evidence_count", "effort", "reasoning",
                       "reasoning_key", "reasoning_params": {"action_key", "assumption_key", ...},
                       "evidence_refs": [...], "drafted_by": "template" | "<provider>"}],
  "recommendation_status": "ok" | "failed", "recommendation_error": null | "<short, redacted message>",
  "recommendations_total": 14,
  "admission": {"admissible", "status", "reasons": [], "query_coverage", "sample_completeness",
                "missing_query_ids": [], "missing_providers": [], "collection_span_days", "policy_version": "v0"},
  "entities": {"self": "Gajanan Vada Pav", "<competitor_id>": "<display name>"},
  "raw_observations": [{"observation_id", "query_id", "query_text", "intent_type", "provider_id", "model_version",
                        "response_text", "mentions": [{"entity_id","entity_kind","rank","char_start","char_end","is_passing_mention"}]}]
}
```

`observation_id` is `"<provider_id>:q<idx>-s<sample>"`, and `query_id` is `"q<idx>"`.

`recommendation_status` is `"failed"` when drafting raised; the run is still saved with its scores and gaps, and
`recommendation_error` carries the exception type + first line (URLs and credential-like strings redacted, ≤160
chars) so the UI can say "couldn't draft" instead of "none found". `recommendations_total` counts valid
recommendations before the top-10 cap. `evidence_count` is the n behind `confidence = max(0.2, min(1, n/10))`.
`reasoning` stays the English text; `reasoning_key` + `reasoning_params` (templates in
`app/recommendation/reasoning.py`, listed in `REASONING_KEYS.md`) let the UI translate it. Older records normalise to
`"ok"` / `null` / `len(recommendations)`, with `evidence_count = len(evidence_refs)` and no `reasoning_key`.

`mention_summary` (`app/analysis/summary.py`, pure) counts answers per tracked entity over the **scored** raw
observations only (PRD §10.1), so `total_answers == observation_count`. `entities` has exactly one entry per key of
`entities` ("self" + every competitor, zeros included); "discovered" entities are never listed. An answer counts once
per entity however often it names it; `answers_ranked_first` counts answers where that entity has `rank == 1` (named
before every other tracked entity). Older records without the field get it computed on read from their stored raw
observations (`scored != false`) and `entities` map.

Records written by the pipeline also carry `"unscored_observation_count": <int>` — the number of `scored: false`
raw observations appended after the scored ones (0 when none; absent in older records). `observation_count`
counts scored observations only.

Each raw observation also carries `"scored": bool`, which is `true` when absent in legacy records. Brand-named
questions from a customised question set (§8) are asked and stored for Evidence with `scored: false`, `query_id`
`"p<idx>"` and `observation_id` `"<provider_id>:p<idx>-s<sample>"`. They never reach the scorer, the gap detector,
the recommendation engine or the admission counts.

**Metrics v2 additions** (all additive, docs/METRICS_v2.md): `metrics_v2` (Visibility Index block incl. per-cell
sums; served without `cells`), `alias_table` + `alias_signature`, `detection_config`, `bootstrap {seed, iterations}`,
`mde_reference`, `uptake_priors`, `code_sha`; the newest snapshot of a list also carries `trend_verdict_v2`. Runs
without stored v2, or stored under an older metric version, are rescored from their answers on read.
Rescored metrics are kept apart from the run, per metric version and alias table (`run_metrics`, or
`DATA_DIR/metrics/<brand>/<run_id>.<versions>.json`); the run's own record never changes.

## 6. Recommendation engine — `app/recommendation/engine.py`

```python
@dataclass(frozen=True)
class Recommendation:
    recommendation_id: str; gap_id: str; action: str; action_class: str
    priority: float; delta_composite: float; confidence: float; effort: int
    reasoning: str; evidence_refs: tuple[str, ...]; drafted_by: str = "template"

def recommend(gaps: list[Gap], observations: list[Observation], self_entity_id: str,
              competitor_entity_ids: frozenset[str], *, entity_names: dict[str, str] | None = None,
              max_recommendations: int = 10) -> list[Recommendation]     # sorted by priority desc
```

Metrics v2: `recommend_detailed(..., metrics_v2=, mde=, priors=, detection_config=)` values each gap by its measured
opportunity (`recommendation/opportunity.py`) and adds `expected_gain_vi`, `opportunity_vi`, `target_vi`,
`self_vi_scope`, `scope_share`, `uptake_prior`, `confidence_method`, `below_mde`, `mde`; `priority = expected_gain_vi ×
confidence / effort`. `delta_composite` (the v1 simulation) is kept as a legacy field.

## 7. HTTP API — `app/interface/main.py` (`uvicorn app.interface.main:app`)

| method | path                                              | result                                           |
|--------|---------------------------------------------------|--------------------------------------------------|
| GET    | `/health`                                         | `{status, storage: "postgresql"\|"files", admin_locked}`; 503 with `status: "error"` when storage can't be used |
| GET    | `/providers`                                      | `ProviderInfo[]` (never keys)                    |
| GET    | `/brands`                                         | `BrandSummary[]` = `[{brand_key, brand, has_data, is_pilot, question_count: int|null}]` |
| POST   | `/brands`                                         | create brand (spec above) → 201 BrandSummary; 422 on invalid |
| DELETE | `/brands/{key}`                                   | removes the business, its data and job records. 403 for a sample brand, 409 while a job for it is queued or running |
| POST   | `/brands/{key}/campaigns/{id}/regenerate-image`   | `{format, prompt?, style?, seed?, overlay_text?}` → `Campaign`. `overlay_text` (≤48) replaces the words on the picture; blank keeps them; 422 naming an unsupported claim |
| GET    | `/brands/{key}/snapshots/latest`                  | Snapshot without `raw_observations`; 404 if none |
| GET    | `/brands/{key}/snapshots`                         | Snapshot[] oldest first, without `raw_observations` |
| GET    | `/brands/{key}/snapshots/{run_id}/observations`   | `raw_observations[]` + `entities`                |
| GET    | `/brands/{key}/questions`                         | `QuestionSet` (§8); 404 unknown brand            |
| PUT    | `/brands/{key}/questions`                         | body `{questions: [{text, intent_type?, source?, enabled?}]}` → `QuestionSet`; 422 with a readable message |
| DELETE | `/brands/{key}/questions`                         | reset to the suggested questions → `QuestionSet` |
| POST   | `/brands/{key}/runs`                              | body `{providers?: "auto", samples?: 3, round?: null}` → 202 `Job`. `round` only affects synthetic data; when null it is the brand's synthetic run count + 1 |
| GET    | `/brands/{key}/snapshots/{run_id}/calls`          | `{brand_key, run_id, summary[], calls[]}`: every request the run sent to a real AI (model version, latency, tokens, list-price `cost_usd`, error code) and a summary per provider. Empty for practice runs and runs older than the log |
| GET    | `/brands/{key}/schedule`                          | the brand's repeating run, or `null` |
| PUT    | `/brands/{key}/schedule`                          | body `{cadence: "daily" or "weekly", weekday: 0 (Monday) to 6, hour, timezone, providers, samples, enabled}` → `ScheduleOut`. Admin token when one is set; 422 invalid or Anthropic; 409 when all schedules together would exceed an AI's daily request limit |
| DELETE | `/brands/{key}/schedule`                          | `{brand_key, deleted}`. A run it already started carries on |
| GET    | `/jobs/{job_id}`                                  | `Job`                                            |
| GET    | `/jobs?brand_key=`                                | `Job[]` submitted since server start, optionally filtered by brand |
| POST   | `/jobs/{job_id}/cancel`                           | `Job`; 404 if unknown, 409 if already finished   |
| POST   | `/jobs/{job_id}/skip`                             | body `{provider_id: str | null}` → `Job`. A provider id stops calling that provider; `null` skips every remaining call and goes straight to scoring what was collected. 404 unknown job; 409 unless running (cancel a queued job instead); 422 if the job doesn't use that provider |

`Job` = `{job_id, brand_key, status: "queued"|"running"|"completed"|"partial"|"failed"|"cancelled"|"interrupted", message, done, total, run_id|null, error|null, providers: ProviderProgress[]}`.

`BrandSummary.question_count` is the number of scored questions the next run would ask (the brand's `QuestionSet`
`scored_count`, §8); `null` for a brand that only has stored snapshots and no setup. `POST /brands` returns it too.

`ProviderProgress` = `{provider_id, label, done, total, succeeded, failed, state: "queued"|"running"|"waiting"|"skipped"|"done", note: str|null, wait_seconds: int|null, skip_reason: "user"|"auto"|"failures"|"unavailable"|null}`,
one per provider in the order the run uses them (empty until the run starts). `note` is a short English string,
e.g. `waiting 40s — rate limited`, `auto-skipped after 2 min without an answer`, `skipped after 3 failures in a row`.
`skip_reason` says why a provider ended as `skipped`: the user skipped it (or pressed Finish now), it was
auto-skipped after 2 minutes without an answer, it failed 3 calls in a row, or it could not be built. It is `null`
otherwise. The UI words this itself; `note` is the English fallback.

`wait_seconds` is the current retry wait in whole seconds (rounded up) while `state == "waiting"`, and `null` in every
other state — use it (not `note`) to show a translated "waiting 40s".
A skipped provider's `done` equals its `total`.

Jobs run in a background thread, one at a time. Each job's record is stored, so after a restart a queued run starts again
and one that was cut off becomes `interrupted`. Answers are saved as they arrive (`app/tracking/journal.py`); once an
interrupted run has been quiet for 10 minutes, the scheduler scores what was collected and stores it as `partial`.
`Job.trigger` is `manual` or `schedule`.

Cancelling a queued job drops it. Cancelling a running job is cooperative: the run stops at the next provider call
during collection (interrupting a retry wait) and saves nothing. Once collection has finished, a late cancel is
ignored and the run completes. Skip requests (§4) are cooperative in the same way. A job's cancel/skip requests are
discarded when it finishes, and only the 100 most recent finished jobs are kept.
The frontend's check screens re-attach to a brand's active job via `GET /jobs?brand_key=`.

`GET /brands/{key}/runs` is a hidden alias of `/brands/{key}/snapshots`. The frontend uses `/snapshots`.

A `Job` has a `kind`: `analysis`, `campaign`, `source_check`, `language_check` or `website_check`.

All routes: a body over 5 MB gets 413. A 422 for a malformed request lists `{type, loc, msg}` and never repeats what was sent.

Metrics v2 routes: `GET /brands/{key}/compare?from=&to=` (matched comparison of two runs), `GET /brands/{key}/impact`
(impact ledger with evaluations and calibrated
priors; one verdict per entry from the first comparable run, `latest_reading` for newer ones, and status
`baseline_reused` when a rise is measured from the run that found the gap), `GET /brands/{key}/snapshots/{run_id}/bundle` (verifiable zip).

Truth Check and rival discovery (neither calls an AI):

| method | path | result |
|--------|------|--------|
| GET / PUT | `/brands/{key}/facts` | `BrandFacts`: `{address, areas[], hours {open, close} or null, closed_days[] or null, prices[{item, min, max}], services[{name, offered}], ask_in_checks, updated_at, fact_questions[]}`. Empty or null means not confirmed, so not checked. 422 with a readable message |
| GET | `/brands/{key}/truth-check?run=` | one run's stored answers (default: the latest) compared with the current facts: `{confirmed, by_name_answers, facts[]}`, one row per confirmed fact (METRICS_v2 §6.1) |
| GET / POST | `/brands/{key}/rivals` | businesses the latest answers name that the brand doesn't track (METRICS_v2 §6.2). POST body `{name, choice: "track" or "dismiss" or "reset"}` |

When `ADMIN_TOKEN` is set, changing a pilot brand's facts or rivals needs it. In file mode: `DATA_DIR/facts/<brand_key>.json`
(`app/brands/facts.py`) and `DATA_DIR/rivals/<brand_key>.json` (`app/brands/rivals.py`); deleting a brand removes both.

While facts are confirmed and `ask_in_checks` is on, a run asks up to 4 more questions that name the brand (intent
`fact_check`, `scored: false`). They are listed in `QuestionSet.fact_questions`, are not part of the frozen set, and so
change neither the content hash, the `comparability_key` nor any score. The snapshot stores the facts it was checked
against as `confirmed_facts` (absent on older runs), and the bundle verifier recomputes the comparison from them.
A `representation` gap's `detail` carries `fact` (`location`, `hours`, `closed_days`, `price:<item>`, `service:<name>`),
`wrong_count` and `stated_count`. `detect_gaps` takes the comparison as `fact_checks=`.

Experiments and the weekly brief (METRICS_v2 §13, §14). They are events in the impact ledger's log, so they need no storage of
their own:

| Method | Path | Result |
|---|---|---|
| GET | `/brands/{key}/brief` | `{changed[], wrong[], next, run_id, data_origin}`; each item is `{kind, ...facts}` and the UI words it. `next` is always one step |
| GET | `/brands/{key}/experiments` | every experiment, oldest first: its plan, `questions_missing` and `state {phase, reason, baseline_ids, followup_ids, done_at, wait_until, deadline, result}` |
| POST | `/brands/{key}/experiments/plan` | body `{surface: "answers" or "web", recommendation_id, targets?, baseline_checks?, followup_checks?, wait_days?, check_every_days?}` → the full plan with `planned_mde`, not saved. 422 `{code, message}` when the fix can't be tested; the codes are in `tracking/experiments.py` |
| POST | `/brands/{key}/experiments` | same body → 201, locked. Admin token for a live web experiment when one is set, because it starts paid checks |
| POST | `/brands/{key}/experiments/{id}/fix` | the owner made the fix; also moves the suggestion's card to Done. 409 when there is no check before it |
| POST | `/brands/{key}/experiments/{id}/stop` | ends it without a result; 409 when it has ended |

An `ImpactEntry` that is an experiment's fix carries `experiment_id`. The scheduler thread starts the source checks a web
experiment is due; "answers" experiments count the brand's normal runs.

Source Map (METRICS_v2 §12; separate from runs):

| method | path | result |
|--------|------|--------|
| GET | `/source-services` | `[{provider_id, label, configured, live, tested}]`: `groq-search`, `tavily-groq`, `claude-search`, `openai-search` and the offline `demo`. Never keys |
| POST | `/brands/{key}/source-map` | body `{provider_id: "demo", samples: 1 to 3}` → 202 `Job` with `kind: "source_check"`. Returns the brand's running one if there is one. Admin token for a live service when one is set; 422 with the reason (missing key, daily limit, no scorable question) |
| GET | `/brands/{key}/source-map?check_id=` | `{check or null, checks[] newest first, question_count}`. Default: the newest check |
| GET | `/brands/{key}/source-map/{check_id}/answers` | the answers, as raw observations plus `citations[{page_id, url, title, start, end}]`, `wrong_facts[{fact, said, start, end}]`, `searches`, `unmapped_markers` |

A check: `{check_id, status: "completed" or "partial", data_origin, provider_id, provider_label, provider_tested,
model_versions, samples, counts, entities, pages[]}`. A page: `{page_id, url, title, influence, ci95, questions_cited,
question_count, observation_ids, best_place, worst_place, status, names_brand, competitor_ids, read_status, http_status,
excerpt, gap_id, recommendation_id}`. `gap_id` and `recommendation_id` are set exactly when `status` is `gap`; the
recommendation goes to `POST /brands/{key}/campaigns` like any other. Page text is not stored, only a 160-character excerpt.

Stored in the `source_checks` table, or `DATA_DIR/source_checks/<brand_key>/<check_id>.json` with the answers in
`<check_id>.answers.json`; deleting a brand removes them. A cancelled check saves nothing.

Cited pages are untrusted addresses. `collection/sources/page_reader.py` is the only code that opens them: it obeys
robots.txt, refuses private and reserved network addresses (checked again on every redirect), connects to the exact address
it checked, and limits time and size. Use it for any other page the app has to read.

Language gap and website check (METRICS_v2 §15, §16; separate from runs):

| method | path | result |
|--------|------|--------|
| GET | `/brands/{key}/languages?check_id=` | the newest or named check, the list of checks, the brand's translations and names, and the AIs that can be asked. Never keys |
| PUT | `/brands/{key}/languages` | saves the Hindi and Marathi questions, their `approved` marks and the Devanagari names. 422 with the reason |
| POST | `/brands/{key}/languages/draft` | an AI drafts the missing translations. They are returned as drafts, never approved, and not saved |
| POST | `/brands/{key}/languages/check` | body `{provider_id, samples: 1 to 3}` → 202 `Job`. Admin token for a real AI when one is set; 422 with the reason (missing key, daily limit, fewer than 6 questions in all three languages) |
| GET | `/brands/{key}/languages/{check_id}/answers` | the answers, with `language` and `concept_id` |
| GET | `/brands/{key}/website?check_id=` | the newest or named check, and the code to paste, built from the facts as they are now |
| POST | `/brands/{key}/website` | body `{url}`, or `url: null` for the practice site → 202 `Job`. 422 when it isn't a web address |

Exact fields are the response models in `interface/schemas.py`. Findings carry no `gap_id` and never become a recommendation: they
are facts about a site or a comparison, not gaps from a run. All three kinds of check are stored by `tracking/check_store.py`, in a
table each (`source_checks`, `language_checks`, `website_checks`) or a folder each under `DATA_DIR`. An alias row carries
`match_rule` only when it has one (`devanagari1`); its absence means the original rule.

CORS is open to `http://localhost:5173` and `http://localhost:8080`. The frontend reads its API base from `VITE_API_BASE`
(default `/api`); nginx or the Vite proxy forward `/api/*` to the backend with the `/api` prefix stripped.

Job `message` strings are human-readable and shown directly in the UI, for example
`Groq · question 4 of 20, answer 2 of 3 · “best vada pav outlet for students” · brand mentioned`. Failures are
summarised (`rate limited`, `provider error 503`, `timed out`) and never include raw exception text. `done` and
`total` count API calls: providers × questions × samples.

## 8. Question sets: `app/querysets/custom.py`

Customers can review and edit the questions the LLMs are asked (DESIGN §3, mandatory human review).

- **No saved file** (the default): the run uses `freeze(generate_draft(params))`, filtered to unprompted questions,
  exactly as before. The hash and `comparability_key` are unchanged.
- **Saved** as the brand's `questions` document (`DATA_DIR/questions/<brand_key>.json` in file mode): `{questions: [{text, intent_type, source, enabled}], updated_at}`.
  Enabled questions are frozen as `template_set_version "v1-custom"`. The new hash starts a new comparability segment,
  and the trend chart breaks the line there.
- A question **names the brand** when `detect_mentions(text, brand.alias_table())` finds the self entity. Those
  questions are asked but not scored (PRD §10.1).
- **Validation:**
  - 1–60 questions, each 3–200 characters, with no case-insensitive duplicates.
  - `intent_type` must be a template intent or `"custom"`.
  - At least one enabled question must be scorable.
  - Saving a list identical to the defaults deletes the file, so the baseline isn't broken for nothing.

```jsonc
// QuestionSet
{"brand_key": "gajanan_vada_pav", "customized": false,
 "questions": [{"id": 0, "text": "best vada pav outlet for students", "intent_type": "category_discovery",
                "source": "template" | "custom", "enabled": true, "names_brand": false, "scored": true}],
 "scored_count": 17, "unscored_count": 0,
 "content_hash": "<sha256>"}
```

`content_hash` is the hash of the query set `build_query_set(brand)` returns right now, i.e. the
`query_set_content_hash` the next run's snapshot will carry. When it differs from the latest snapshot's
`query_set_content_hash`, the questions changed since that check. GET, PUT and DELETE all return it (after the change).
