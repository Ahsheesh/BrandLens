// Mirrors docs/CONTRACT.md (§1 ProviderInfo, §5 snapshot record, §7 HTTP API).
// Coverage/Prominence/SoV/composite here are computed only over the
// unprompted query subset (PRD §10.1) — the API doesn't send prompted data.

export interface BrandSummary {
  brand_key: string;
  brand: string;
  has_data: boolean;
  is_pilot?: boolean;
  /** Scored questions the next run would ask; null when the brand has data but no setup. */
  question_count?: number | null;
}

export interface BrandDeleteResponse {
  brand_key: string;
  deleted: boolean;
}

export interface CreateBrandRequest {
  name: string;
  category: string;
  cities: string[];
  audiences: string[];
  competitors: string[];
  aliases?: string[];
  jobs_to_be_done?: string[];
  /** Only feed brand-named (unscored) questions. */
  use_cases?: string[];
  tasks?: string[];
}

export type ProviderKind = "live" | "offline";

/** GET /providers/usage row (AC-11). `free_tier` is the provider's published cap, not a live balance. */
export interface ProviderUsage {
  provider_id: string;
  label: string;
  runs: number;
  calls: number;
  failed: number;
  /** Answers cut off at the provider's length cap (max_tokens): their tail is missing. */
  truncated: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  /** Runs whose tokens were recorded; older runs only have call counts. */
  tokens_known_runs: number;
  calls_today: number;
  tokens_today: number;
  /** Campaign image requests; not part of `calls`. */
  image_calls: number;
  /** List-price cost of `priced_answers` answers, not a bill; null when no price is known. */
  cost_usd: number | null;
  priced_answers: number;
  avg_latency_ms: number | null;
  last_used_at: string | null;
  free_tier: { requests_per_day: number | null; tokens_per_day: number | null; note: string } | null;
}

export interface ProviderInfo {
  provider_id: string;
  label: string;
  configured: boolean;
  model: string | null;
  kind: ProviderKind;
}

export type JobStatus = "queued" | "running" | "completed" | "partial" | "failed" | "cancelled" | "interrupted";

export type ProviderState = "queued" | "running" | "waiting" | "skipped" | "done";

/** One provider's share of a running job (CONTRACT §7). */
export interface ProviderProgress {
  provider_id: string;
  label: string;
  done: number;
  total: number;
  succeeded: number;
  failed: number;
  state: ProviderState;
  /** e.g. "waiting 40s — rate limited", "auto-skipped after 2 min without an answer" */
  note: string | null;
  /** Current retry wait in whole seconds while state === "waiting", else null. */
  wait_seconds?: number | null;
  /** Why the AI was skipped (state === "skipped"). */
  skip_reason?: "user" | "auto" | "failures" | "unavailable" | null;
}

export interface Job {
  job_id: string;
  brand_key: string;
  status: JobStatus;
  message: string;
  done: number;
  total: number;
  run_id: string | null;
  error: string | null;
  providers?: ProviderProgress[];
  /** "analysis" (a run), "campaign" (Campaign Studio drafting) or one of the checks apart from runs; absent from older servers. */
  kind?: "analysis" | "campaign" | "source_check" | "language_check" | "website_check";
  /** The campaign being drafted when kind === "campaign". */
  campaign_id?: string | null;
}

export type Cadence = "daily" | "weekly";

export interface ScheduleRequest {
  cadence: Cadence;
  /** 0 = Monday to 6 = Sunday; ignored when daily. */
  weekday: number;
  /** 0 to 23 in `timezone`. */
  hour: number;
  timezone: string;
  providers: string;
  samples: number;
  enabled: boolean;
}

/** A brand's recurring run (AC-8). */
export interface Schedule extends ScheduleRequest {
  brand_key: string;
  /** The AIs `providers` means right now; empty when unavailable. */
  resolved_providers: string[];
  live: boolean;
  requests_per_run: number;
  next_run_at: string | null;
  last_due_at: string | null;
  last_outcome: "started" | "skipped_busy" | "skipped_providers" | "skipped_quota" | null;
  last_job_id: string | null;
  last_status: JobStatus | null;
}

/** One AI's requests in a run, from the request log. */
export interface CallSummary {
  provider_id: string;
  label: string;
  models: string[];
  requests: number;
  answered: number;
  retries: number;
  errors: Record<string, number>;
  total_tokens: number;
  cost_usd: number | null;
  unpriced: number;
  median_latency_ms: number | null;
  max_latency_ms: number | null;
}

export interface StartRunRequest {
  providers?: string;
  samples?: number;
  // Synthetic demo data only; omit it and the backend picks the next round.
  round?: number;
}

export type QuestionSource = "template" | "custom";

export interface Question {
  id: number;
  text: string;
  intent_type: string;
  source: QuestionSource;
  enabled: boolean;
  // The question itself names the brand, so a mention is guaranteed: asked and
  // shown in Evidence, but excluded from scores (PRD §10.1).
  names_brand: boolean;
  scored: boolean;
}

export interface QuestionSet {
  brand_key: string;
  customized: boolean;
  questions: Question[];
  scored_count: number;
  unscored_count: number;
  /** Extra brand-named questions the next run asks for the confirmed facts; never scored. */
  fact_questions?: string[];
  /** Hash of the set the next run would use; compare with Snapshot.query_set_content_hash. */
  content_hash?: string;
}

/** What the owner confirmed about the business (Truth Check). null / empty = not confirmed, never checked. */
export interface BrandFactsInput {
  address: string;
  areas: string[];
  hours: { open: string; close: string } | null;
  closed_days: string[] | null;
  prices: { item: string; min: number; max: number | null }[];
  services: { name: string; offered: boolean }[];
  ask_in_checks: boolean;
}

export interface BrandFacts extends BrandFactsInput {
  brand_key: string;
  updated_at: string | null;
  fact_questions: string[];
}

export interface FactExample {
  observation_id: string;
  provider_id: string;
  question: string;
  verdict: "right" | "wrong" | "unclear";
  said: string;
  quote: string;
}

export interface FactCheck {
  /** "location" | "hours" | "closed_days" | "price:<item>" | "service:<name>" */
  fact: string;
  wrong: number;
  right: number;
  unclear: number;
  /** wrong + right: what `wrong_share` is a share of. */
  stated: number;
  wrong_share: number | null;
  /** 95% interval of `wrong_share`, 0–1. */
  ci: [number, number] | null;
  readings: number;
  answers: number;
  evidence_refs: string[];
  examples: FactExample[];
}

export interface TruthCheck {
  brand_key: string;
  run_id: string | null;
  checked_at: string | null;
  data_origin: string | null;
  confirmed: boolean;
  by_name_answers: number;
  facts: FactCheck[];
}

export type RivalChoice = "track" | "dismiss" | "reset";

export interface RivalsResponse {
  brand_key: string;
  run_id: string | null;
  total_answers: number;
  total_questions: number;
  rivals: { name: string; answers: number; questions: number; share: number; ci: [number, number]; providers: string[]; evidence_refs: string[] }[];
  spellings: { name: string; entity_id: string; answers: number }[];
  added: string[];
  dismissed: string[];
  can_track: boolean;
}

export interface QuestionInput {
  text: string;
  intent_type?: string;
  source?: QuestionSource;
  enabled?: boolean;
}

export interface ProviderBreakdown {
  provider_id: string;
  coverage: number;
  observation_count: number;
  mentioned_count: number;
}

/**
 * Scales, exactly as the backend sends them (no conversion in api/client.ts):
 * - `composite_score`, `ci_low`, `ci_high`: 0–100 points (scorer.py), like every score in
 *   `TrendVerdict`. Round with `scoreOutOf100` / `toScore` for display.
 * - `coverage`, `prominence`, `share_of_voice` (and `ProviderBreakdown.coverage`): 0–1 fractions,
 *   shown as percentages via `fmt.percent`.
 * The composite is renormalised over whichever components are defined (not null); see
 * `measuredParts` in format.ts.
 */
export interface AnalysisResult {
  /** 0–1. Always defined (0 when nothing was collected). */
  coverage: number;
  // 0–1, null when Coverage = 0 — DESIGN §1.6/PRD §222: Prominence is undefined,
  // never a misleading 0, for a brand with no mentions.
  prominence: number | null;
  /** 0–1, null when no answer mentioned the brand or any competitor. */
  share_of_voice: number | null;
  /** 0–100 points. */
  composite_score: number;
  /** 0–100 points. */
  ci_low: number;
  /** 0–100 points. */
  ci_high: number;
  per_provider_coverage: ProviderBreakdown[];
}

export type GapType = "presence" | "prominence" | "representation" | "competitive" | "source";

export interface Gap {
  gap_id: string;
  gap_type: GapType | string;
  evidence_refs: string[];
  detail: Record<string, unknown>;
  is_inferred: boolean;
}

export interface Recommendation {
  recommendation_id: string;
  gap_id: string; // never null — PRD AC-7
  action: string;
  action_class: string;
  priority: number;
  delta_composite: number;
  confidence: number;
  effort: number;
  reasoning: string;
  evidence_refs: string[];
  drafted_by: string;
  /** Responses behind it (confidence = min(1, n / 10), floored at 0.2). Older snapshots: absent. */
  evidence_count?: number;
  /** i18n key for `reasoning` (rendered as `dashboard.recs.why.<key>`); absent on older snapshots. */
  reasoning_key?: string;
  /** Values for the reasoning_key placeholders. */
  reasoning_params?: Record<string, string | number>;
  // Metrics v2 (docs/METRICS_v2.md §6), absent on older snapshots: the gap's measured opportunity
  // in Visibility Index points, the assumed share an action captures, and the resulting expected
  // gain; confidence is then the bootstrap probability that the gap is real.
  expected_gain_vi?: number | null;
  opportunity_vi?: number | null;
  target_vi?: number | null;
  self_vi_scope?: number | null;
  scope_share?: number | null;
  uptake_prior?: number | null;
  confidence_method?: "evidence_count" | "bootstrap_gap_holds" | "bootstrap_rule_fires";
  /** True when the expected gain is smaller than what a follow-up run can detect. */
  below_mde?: boolean | null;
  mde?: number | null;
}

export interface SnapshotAdmission {
  admissible: boolean;
  status: string;
  reasons: string[];
  query_coverage: number;
  sample_completeness: number;
  missing_query_ids: string[];
  missing_providers: string[];
  collection_span_days: number;
  policy_version: string;
}

export interface SamplingConfig {
  temperature: number | null;
  system_prompt: string | null;
  samples_per_query: number;
}

export type DataOrigin = "live" | "synthetic" | "replay";
export type EntityKind = "self" | "competitor" | "discovered";

export interface Mention {
  entity_id: string;
  entity_kind: EntityKind;
  rank: number;
  char_start: number;
  char_end: number;
  is_passing_mention: boolean;
}

export interface Observation {
  observation_id: string;
  query_id: string;
  query_text: string;
  intent_type: string | null;
  provider_id: string;
  model_version: string;
  response_text: string;
  mentions: Mention[];
  // false = brand-named question (query_id "p<i>"): shown, never scored. Absent = scored.
  scored?: boolean;
}

export interface ObservationsResponse {
  observations: Observation[];
  entities: Record<string, string>;
}

export interface Snapshot {
  brand_key: string;
  brand: string;
  run_id: string;
  status: "completed" | "partial" | string;
  data_origin?: DataOrigin;
  providers?: string[];
  comparability_key: string;
  collection_started_at: string;
  collection_completed_at: string;
  collection_span_days: number;
  query_set_content_hash: string;
  query_set_template_version: string;
  sampling_config: SamplingConfig;
  observation_count: number;
  mentioned_count: number;
  cluster_count: number;
  analysis_result: AnalysisResult;
  gaps: Gap[];
  recommendations?: Recommendation[];
  admission?: Partial<SnapshotAdmission>;
  entities?: Record<string, string>;
  /** Brand-named answers kept as evidence only (not in observation_count). */
  unscored_observation_count?: number;
  /** Scored answers only; keys are exactly the `entities` keys ("self" + competitors). */
  mention_summary?: MentionSummary;
  /** AC-8 verdict on the history as of this run; only the newest snapshot carries it. */
  trend_verdict?: TrendVerdict;
  /** "failed" when drafting recommendations crashed (the scores are still valid); absent = "ok". */
  recommendation_status?: "ok" | "failed";
  /** Short, safe message when recommendation_status is "failed". */
  recommendation_error?: string | null;
  /** Recommendations that passed validation before the display cap (≥ recommendations.length). */
  recommendations_total?: number;
  /** Metrics v2: the Visibility Index and friends. Absent when the run has no stored answers. */
  metrics_v2?: MetricsV2;
  /** Metrics v2 trend, only on the newest snapshot. */
  trend_verdict_v2?: TrendVerdictV2;
  /** The smallest VI change a follow-up run can detect, used for this run's recommendations. */
  mde_reference?: { value: number | null; method: "previous_run" | "design"; run_id: string | null };
}

// ---------------------------------------------------------------------------
// Metrics v2 (docs/METRICS_v2.md)
// ---------------------------------------------------------------------------

/** One entity's Visibility Index: 100 × mean position weight over the answers (0–100). */
export interface EntityVisibility {
  vi: number;
  /** 95% cluster-bootstrap interval over questions, VI points. */
  ci: [number, number] | null;
  answers: number;
  named: number;
  first: number;
  /** 0–1 */
  presence: number;
  /** 0–1, mean position weight when named. */
  mean_weight_named: number | null;
}

export interface GroupVisibility {
  vi: number;
  answers: number;
  named: number;
  answered: number;
  questions: number;
}

export interface MetricsV2 {
  metric_version: string;
  metric_config_hash: string;
  answers: number;
  questions: number;
  /** 0–1: answers that offered options (not a clarifying question or refusal). */
  answer_rate: number;
  self_id: string;
  entities: Record<string, EntityVisibility>;
  /** Named in fewer than 3 questions: the interval is wide by necessity. */
  low_information: boolean;
  market_position: { rank: number; of: number; rank_low: number; rank_high: number; agreement: number | null };
  share_of_recommendations: { value: number; ci: [number, number] | null } | null;
  head_to_head: Record<string, { wins: number; losses: number; win_rate: number | null; ci: [number, number] | null }>;
  question_reach: { named: number; reliable: number; of: number };
  per_question: Record<string, { text: string; intent: string; answers: number; named: number; vi: number; best_competitor_vi: number }>;
  per_provider: Record<string, GroupVisibility>;
  per_intent: Record<string, GroupVisibility>;
  /** Optimistic smallest detectable change for a rerun, VI points. */
  mde_design: number | null;
  /** Recomputed from stored answers with today's competitor list. */
  rescored?: boolean;
  /** Share of matched cells with the previous run (0–1); null for the first run. */
  overlap_with_previous?: number | null;
}

export type MatchedVerdict =
  | "rose_after"
  | "leaning_up"
  | "no_detectable_change"
  | "leaning_down"
  | "fell_after"
  | "insufficient_data"
  /** Named in neither run: no information about change, not "no change". */
  | "not_named";

/** Paired comparison of two runs on their shared question × AI × model cells (VI points). */
export interface MatchedComparison {
  entity_id: string;
  matched_cells: number;
  /** 0–1 */
  overlap: number;
  questions: number;
  vi_before: number | null;
  vi_after: number | null;
  delta: number | null;
  ci95: [number, number] | null;
  ci80: [number, number] | null;
  mde: number | null;
  verdict: MatchedVerdict;
}

export interface TrendVerdictV2 {
  status: MatchedVerdict | "improving" | "declining" | "no_clear_trend";
  method: "none" | "matched" | "question_slopes";
  direction: "up" | "down" | null;
  n_points: number;
  segment_run_ids: string[];
  comparison: MatchedComparison | null;
  /** The two runs `comparison` is about (only admissible runs count, so the newest may be skipped). */
  previous_run_id?: string;
  latest_run_id?: string;
  slope: { x_unit: "day" | "run" | null; value: number | null; ci_low: number | null; ci_high: number | null; per_week: number | null } | null;
}

/** answers: normal runs, so the Visibility Index. web: source checks, a separate number. */
export type ExperimentSurface = "answers" | "web";

export interface ExperimentRequest {
  surface: ExperimentSurface;
  recommendation_id: string;
  /** Question keys; left out for the proposed ones. */
  targets?: string[];
  baseline_checks?: number;
  followup_checks?: number;
  wait_days?: number;
  check_every_days?: number;
}

export interface ExperimentPlan {
  surface: ExperimentSurface;
  action: string;
  competitor_id: string | null;
  recommendation_id: string;
  gap_id: string;
  page: { page_id: string; url: string } | null;
  targets: string[];
  comparison: string[];
  questions: { key: string; text: string; intent_type: string; in_gap: boolean; target: boolean }[];
  providers: string[];
  live: boolean;
  samples: number;
  baseline_checks: number;
  followup_checks: number;
  wait_days: number;
  check_every_days: number;
  followup_days: number;
  /** VI points. within_check: estimated from one check, so it ignores drift. */
  planned_mde: { value: number | null; method: "history" | "within_check" | null };
  requests: number;
}

export interface ExperimentResult {
  verdict: MatchedVerdict | "confounded";
  reason: "no_checks" | "model_changed" | "too_few_matches" | null;
  /** The change and its difference from the comparison questions both exclude 0. */
  clear: boolean;
  everything_moved: boolean;
  primary: MatchedComparison | null;
  comparison: { questions: number; delta: number | null; ci95: [number, number] | null; verdict: MatchedVerdict } | null;
  difference: number | null;
  difference_ci95: [number, number] | null;
  confounded_by: string[];
  dropped_providers: string[];
  decided_at: string;
}

export type ExperimentPhase = "baseline" | "ready" | "waiting" | "followup" | "decided" | "stopped";

export interface Experiment extends ExperimentPlan {
  experiment_id: string;
  locked_at: string;
  stopped_at: string | null;
  /** Locked questions the next check would not ask (edited or turned off). */
  questions_missing: number;
  state: {
    phase: ExperimentPhase;
    reason: "owner" | "fix_undone" | "no_baseline" | null;
    baseline_ids: string[];
    followup_ids: string[];
    done_at: string | null;
    wait_until: string | null;
    deadline: string | null;
    result: ExperimentResult | null;
  };
}

interface BriefExperiment {
  experiment_id: string;
  surface: ExperimentSurface;
  action: string;
  competitor_id: string | null;
  gap_id: string;
  page_url: string | null;
  phase: ExperimentPhase;
  deadline: string | null;
}

interface BriefSuggestion {
  recommendation_id: string;
  gap_id: string;
  action: string;
  competitor_id: string | null;
  expected_gain_vi: number | null;
  mde: number | null;
  below_mde: boolean | null;
  gap: Gap;
}

export interface BriefPage {
  page_id: string;
  recommendation_id: string;
  url: string;
  title: string;
  influence: number;
  ci95: [number, number];
  questions_cited: number;
  question_count: number;
  data_origin: "live" | "synthetic";
}

export type BriefChange =
  | {
      kind: "visibility";
      verdict: MatchedVerdict;
      delta: number | null;
      ci95: [number, number] | null;
      from_at: string;
      to_at: string;
    }
  | { kind: "first_check" | "no_recent_check"; at: string }
  | (BriefExperiment & { kind: "experiment_decided"; result: ExperimentResult });

export type BriefProblem =
  | { kind: "check_failed" | "check_incomplete"; at: string }
  | { kind: "check_skipped"; outcome: string; at: string }
  | { kind: "wrong_fact" | "gap"; gap: Gap }
  | { kind: "page"; page: BriefPage };

export type BriefStep =
  | { kind: "first_run" }
  | { kind: "repair_checks"; problem: "check_failed" | "check_incomplete" | "check_skipped" }
  | (BriefSuggestion & { kind: "correct_fact" })
  | (BriefSuggestion & { kind: "suggestion"; page: BriefPage | null })
  | (BriefExperiment & { kind: "experiment_fix" | "experiment_check" })
  | (BriefExperiment & { kind: "wait_experiment"; next_check_at: string | null })
  | { kind: "page"; page: BriefPage; gap_id: string }
  | { kind: "wait"; next_check_at: string | null };

/** GET /brands/{key}/brief. `next` is always exactly one step. */
export interface WeeklyBrief {
  brand_key: string;
  generated_at: string;
  run_id: string | null;
  data_origin: string | null;
  changed: BriefChange[];
  wrong: BriefProblem[];
  next: BriefStep;
}

export type ImpactStatus = MatchedVerdict | "waiting" | "no_baseline" | "confounded" | "baseline_reused";

/** GET /brands/{key}/impact — one completed action and what was measured after it. */
export interface ImpactEntry {
  ledger_id: string;
  suggestion_key: string;
  action: string;
  competitor_id: string | null;
  gap_ids: string[];
  scopes: Record<string, unknown>[];
  done_at: string;
  closed_at: string | null;
  source: "board" | "campaign" | string;
  campaign_id: string | null;
  /** The planned experiment this action is the fix of: its result replaces this evaluation. */
  experiment_id?: string | null;
  pre_run_id: string | null;
  prediction: { expected_gain_vi?: number | null; opportunity_vi?: number | null; confidence?: number | null; mde?: number | null };
  evaluation: {
    status: ImpactStatus;
    basis?: "targeted" | "overall" | null;
    /** "reused": the run before the action is the one that first found its gap. */
    baseline?: "fresh" | "reused" | "unknown" | null;
    /** The newest run's change when it isn't the one judged: a reading, not a verdict. */
    latest_reading?: { run_id: string; questions: number; delta: number | null; ci95: [number, number] | null } | null;
    pre_run_id: string | null;
    post_run_id: string | null;
    primary?: MatchedComparison | null;
    scope_share?: number | null;
    measured_overall?: number | null;
    untargeted?: { questions: number; delta: number | null; ci95: [number, number] | null; verdict: MatchedVerdict; difference_in_differences?: number | null; difference_ci95?: [number, number] | null } | null;
    market_drift?: number | null;
    placebo?: { pairs: number; fired: number; rate: number | null } | null;
    confounded_by?: string[] | null;
    prediction_check?: { expected_gain_vi: number | null; measured_overall: number | null; error: number | null } | null;
  };
}

export interface ImpactResponse {
  brand_key: string;
  entries: ImpactEntry[];
  priors: { default: Record<string, number>; calibrated: Record<string, number> };
}

export type TrendStatus =
  | "insufficient_data"
  | "no_change_detected"
  | "change_detected"
  | "no_clear_trend"
  | "improving"
  | "declining";

/** PRD §11.6 / AC-8 trend statistics over the latest comparable segment (same comparability_key,
 * admissible runs only). Scores and slopes are on the 0–100 scale, like `AnalysisResult.composite_score`.
 * 2–3 runs: last two compared by CI overlap; 4+: Theil–Sen slope with a bootstrap CI. */
export interface TrendVerdict {
  status: TrendStatus;
  method: "none" | "ci_overlap" | "theil_sen";
  direction: "up" | "down" | null;
  n_points: number;
  n_excluded: number;
  comparability_key: string | null;
  first_run_id?: string | null;
  last_run_id?: string | null;
  previous_score?: number | null;
  previous_ci_low?: number | null;
  previous_ci_high?: number | null;
  latest_score?: number | null;
  latest_ci_low?: number | null;
  latest_ci_high?: number | null;
  delta?: number | null;
  /** "day": x = days since the first run; "run": x = run index (runs < 1 day apart). */
  x_unit?: "day" | "run" | null;
  /** Points per x_unit. */
  slope?: number | null;
  slope_ci_low?: number | null;
  slope_ci_high?: number | null;
  slope_per_week?: number | null;
  slope_per_week_ci_low?: number | null;
  slope_per_week_ci_high?: number | null;
  span_days?: number | null;
  bootstrap_iterations?: number | null;
  valid_resamples?: number | null;
}

export interface MentionSummary {
  total_answers: number;
  entities: Record<string, { answers_mentioning: number; answers_ranked_first: number }>;
}

// ---------------------------------------------------------------------------
// Brand profile (GET/PUT /brands/{key}) and recommendation board (GET/PUT /brands/{key}/board)
// ---------------------------------------------------------------------------

/** Everything saved about a brand. Pilot (sample) brands are read-only. */
export interface BrandProfile {
  brand_key: string;
  brand: string;
  is_pilot: boolean;
  category: string;
  cities: string[];
  competitors: string[];
  aliases: string[];
  audiences: string[];
  jobs_to_be_done: string[];
}

/** PUT /brands/{key} body. Same validation as CreateBrandRequest; 403 for a pilot brand. */
export interface UpdateBrandRequest {
  name: string;
  category: string;
  cities: string[];
  audiences: string[];
  competitors: string[];
  aliases?: string[];
  jobs_to_be_done?: string[];
}

/** Kanban columns (PRD §11.4 decisions: approve → in progress/done, reject, save for later). */
export type BoardColumn = "suggested" | "saved" | "in_progress" | "done" | "rejected";

export const BOARD_COLUMNS: BoardColumn[] = ["suggested", "saved", "in_progress", "done", "rejected"];

export interface BoardCardState {
  column: BoardColumn;
  /** Position within its column, ascending. */
  order: number;
  updated_at: string;
}

/** Keyed by the stable suggestion group key (`action|competitor_id`), so it survives across runs. */
export interface BoardState {
  brand_key: string;
  cards: Record<string, BoardCardState>;
}

// ---------------------------------------------------------------------------
// Campaign Studio (PRD §11.5 / AC-10). Mirrors backend/src/app/distribution/types.py exactly:
// JSON field names are the dataclass field names.
// ---------------------------------------------------------------------------

export type ChannelId =
  | "facebook_page"
  | "instagram"
  | "x"
  | "linkedin"
  | "google_business"
  | "whatsapp"
  | "export"
  | "sandbox";

export const CHANNEL_IDS: ChannelId[] = [
  "facebook_page",
  "instagram",
  "x",
  "linkedin",
  "google_business",
  "whatsapp",
  "export",
  "sandbox",
];

/** connected: can publish now · export_only: no credentials / no API (copy + download) · disabled: off in config. */
export type ChannelMode = "connected" | "export_only" | "disabled";

/** generating → ready → approved → published | partially_published | failed. Any edit to an approved
 * campaign drops it back to "ready" (approval revoked). */
export type CampaignStatus = "generating" | "ready" | "approved" | "published" | "partially_published" | "failed";

export type DeliverableKind =
  | "social_post"
  | "article"
  | "faq"
  | "profile_copy"
  | "video_script"
  | "review_request"
  | "listing"
  | "outreach_email"
  | "community_answer";

export type ImageFormat = "square" | "portrait" | "landscape" | "story" | "gbp";

/** Output image sizes, px [width, height]. */
export const IMAGE_SIZES: Record<ImageFormat, [number, number]> = {
  square: [1080, 1080],
  portrait: [1080, 1350],
  landscape: [1200, 675],
  story: [1080, 1920],
  gbp: [1200, 900],
};

/** Per-channel hard limits used by validation (characters). */
export const TEXT_LIMITS: Record<ChannelId, number> = {
  facebook_page: 63_206,
  instagram: 2_200,
  x: 280,
  linkedin: 3_000,
  google_business: 1_500,
  whatsapp: 4_096,
  export: 1_000_000,
  sandbox: 1_000_000,
};

/** blocked = the approval gate refused. */
export type EventOutcome = "published" | "failed" | "exported" | "blocked";

/** One generated image (base scene from an image provider + our text overlay). */
export interface Asset {
  asset_id: string;
  format: ImageFormat;
  /** Relative to DATA_DIR/media, e.g. "<campaign_id>/<asset_id>.png"; served at GET /media/{path}. */
  path: string;
  /** "gemini" | "cloudflare" | "template" */
  provider: string;
  prompt: string;
  seed: number | null;
  overlay_text: string | null;
  created_at: string;
}

/** Copy for one channel. `approved_hash` is set on approval; an edit that changes the content makes
 * the campaign unpublishable until re-approved. */
export interface Variant {
  channel: ChannelId;
  text: string;
  hashtags: string[];
  link: string | null;
  asset_id: string | null;
  alt_text: string | null;
  enabled: boolean;
  approved_hash: string | null;
  /** Validation problems (too long, unsupported claim…). */
  issues: string[];
}

/** Non-post output of the kit (article, FAQ + JSON-LD, profile copy, script, email…). */
export interface Deliverable {
  kind: DeliverableKind;
  title: string;
  /** markdown */
  body: string;
  /** e.g. {"jsonld": "..."} or {"qr_url": "..."} */
  extra: Record<string, string>;
}

/** One publish/export attempt on one channel (AC-10: logged regardless of outcome). */
export interface DistributionEvent {
  event_id: string;
  campaign_id: string;
  recommendation_id: string;
  channel: ChannelId;
  outcome: EventOutcome;
  at: string;
  external_url: string | null;
  external_id: string | null;
  error: string | null;
  content_hash: string | null;
}

export interface AuditLogEntry {
  entry_id: string;
  actor: string;
  action: string;
  target_ref: string;
  at: string;
  context: Record<string, string>;
}

export interface Campaign {
  campaign_id: string;
  brand_key: string;
  recommendation_id: string;
  /** AC-7: never empty. */
  gap_id: string;
  action: string;
  /** Board card key (`action|competitor_id`) so the board status can follow. */
  suggestion_key: string;
  status: CampaignStatus;
  created_at: string;
  updated_at: string;
  headline: string;
  variants: Variant[];
  assets: Asset[];
  deliverables: Deliverable[];
  events: DistributionEvent[];
  /** "gemini:<model>" | "groq:<model>" | "template" */
  drafted_by: string;
  approved_at: string | null;
  /** Generation job while status === "generating". */
  job_id: string | null;
}

export interface ChannelStatus {
  channel: ChannelId;
  label: string;
  mode: ChannelMode;
  detail: string;
  /** X free-tier posts left this month, when known. */
  quota_remaining: number | null;
}

export interface PublishResult {
  ok: boolean;
  external_url: string | null;
  external_id: string | null;
  error: string | null;
}

/** POST /brands/{k}/campaigns → 202. Poll `job` with getJob until terminal, then refetch the campaign. */
export interface CreateCampaignResponse {
  campaign: Campaign;
  job: Job;
}

/** PATCH /brands/{k}/campaigns/{cid}/variants/{channel} */
export interface VariantPatch {
  text?: string;
  hashtags?: string[];
  link?: string | null;
  enabled?: boolean;
  asset_id?: string | null;
  alt_text?: string | null;
}

/** POST /brands/{k}/campaigns/{cid}/deliverables/{index} */
export interface DeliverablePatch {
  title?: string;
  body?: string;
}

/** POST /brands/{k}/campaigns/{cid}/regenerate-image */
export interface RegenerateImageRequest {
  format: ImageFormat;
  /** Words drawn on the picture, 48 characters at most; blank keeps the old ones. */
  overlay_text?: string;
  prompt?: string;
  style?: string;
  seed?: number;
}

// --- per-brand connected accounts (mirrors distribution/types.py AccountStatus) --------------------

export type AccountMethod = "oauth" | "manual" | "env";
export type AccountState = "connected" | "not_connected" | "needs_setup" | "pending_approval" | "expired";

/** One brand's account on one channel. Never contains secrets. */
export interface AccountStatus {
  channel: ChannelId;
  state: AccountState;
  method: AccountMethod | null;
  account_name: string | null;
  account_id: string | null;
  connected_at: string | null;
  expires_at: string | null;
  /** The platform's OAuth app keys are configured, so a "Connect" button can be offered. */
  oauth_available: boolean;
  /** Field names the manual-entry form needs (e.g. ["page_id", "page_token"]). */
  manual_fields: string[];
  detail: string;
}

// ---------------------------------------------------------------------------
// Source Map: questions asked with web search on. Never part of the Visibility Index.
// ---------------------------------------------------------------------------

/** A service that can answer with web search on. */
export interface SourceService {
  provider_id: string;
  label: string;
  configured: boolean;
  /** false = made-up practice pages; no AI is asked. */
  live: boolean;
  /** false = its real answers have not been compared with how the app reads them yet. */
  tested: boolean;
}

/** "gap" = names a tracked rival but not the brand, and is cited for at least 2 questions. */
export type SourcePageStatus = "names_you" | "gap" | "seen_once" | "rival_page" | "names_nobody" | "partly_read" | "unread";
export type SourceReadStatus = "ok" | "robots" | "blocked" | "unsupported" | "failed" | "not_read";

export interface SourcePage {
  page_id: string;
  url: string;
  title: string;
  /** 0–1: share of a question's answers that cite the page, averaged over questions. */
  influence: number;
  ci95: [number, number];
  questions_cited: number;
  question_count: number;
  observation_ids: string[];
  /** The places in the ranking its range allows (1 = top). */
  best_place: number;
  worst_place: number;
  status: SourcePageStatus;
  names_brand: boolean;
  competitor_ids: string[];
  read_status: SourceReadStatus;
  http_status?: number | null;
  /** The words around the first rival named on the page. */
  excerpt?: string;
  gap_id: string | null;
  recommendation_id: string | null;
}

export interface SourceCheck {
  check_id: string;
  brand_key: string;
  created_at: string;
  completed_at: string;
  status: "completed" | "partial";
  stopped_early: string | null;
  data_origin: "live" | "synthetic";
  provider_id: string;
  provider_label: string;
  provider_tested: boolean;
  model_versions: string[];
  samples: number;
  counts: {
    questions_asked: number;
    questions_answered: number;
    answers: number;
    failed: number;
    answers_that_searched: number;
    answers_with_pages: number;
    answers_with_unmapped_marks: number;
  };
  entities: Record<string, string>;
  /** Most influential first. */
  pages: SourcePage[];
}

export interface SourceMapResponse {
  /** null before the first check. */
  check: SourceCheck | null;
  /** Newest first. */
  checks: Pick<SourceCheck, "check_id" | "created_at" | "data_origin" | "provider_label">[];
  question_count: number;
}

export interface Citation {
  page_id: string;
  url: string;
  title: string;
  /** Where in `response_text`; null when the service gave no position. */
  start: number | null;
  end: number | null;
}

/** A statement that conflicts with a fact the owner confirmed (Truth Check). */
export interface WrongFact {
  fact: string;
  said: string;
  start: number;
  end: number;
}

export interface SourceAnswer extends Observation {
  citations: Citation[];
  wrong_facts: WrongFact[];
  searches: number;
  unmapped_markers: number;
}

// --- language gap and website check ---

export type AnswerLang = "en" | "hi" | "mr";
export type TranslatedLang = "hi" | "mr";

export interface Translation {
  text: string;
  source: "ai_draft" | "owner";
  /** Someone who speaks the language has read it. */
  approved: boolean;
}

export interface Translations {
  concept_id: string;
  hi: Translation;
  mr: Translation;
}

export interface LanguageQuestion extends Translations {
  intent_type: string;
  en: string;
  /** Why the next check leaves it out; null when ready. */
  problem: "missing" | "names_brand" | null;
}

export interface EntityNames {
  entity_id: string;
  names: string[];
}

export interface LanguageSetup {
  questions: LanguageQuestion[];
  names: (EntityNames & { label: string })[];
  ready_count: number;
  unapproved_count: number;
  updated_at: string | null;
}

export interface LanguageSetupInput {
  names: EntityNames[];
  translations: Translations[];
}

export interface LanguageCount {
  answers: number;
  named: number;
  share: number | null;
  ci95: [number, number];
}

export interface LanguageResult {
  answers: number;
  questions: number;
  entities: Record<string, LanguageCount>;
  in_another_language: number;
  cut_short: number;
}

export type LanguageVerdict = "lower" | "higher" | "no_clear_difference" | "not_named" | "insufficient_data" | "not_validated";

export interface LanguageContrast {
  language: TranslatedLang;
  level: number;
  visibility_base: number | null;
  visibility: number | null;
  questions: number;
  /** Visibility in this language minus English, in points. */
  delta: number | null;
  ci: [number, number] | null;
  mde: number | null;
  verdict: LanguageVerdict;
}

export interface LanguageCheck {
  check_id: string;
  created_at: string;
  status: "completed" | "partial";
  data_origin: "live" | "synthetic";
  provider_label: string;
  model_versions: string[];
  samples: number;
  entities: Record<string, string>;
  questions: { concept_id: string; texts: Record<AnswerLang, string>; unapproved: TranslatedLang[] }[];
  counts: { asked: number; answers: number; failed: number; unapproved_translations: number; questions_left_out: number };
  languages: Record<AnswerLang, LanguageResult>;
  contrasts: LanguageContrast[];
}

export interface CheckSummary {
  check_id: string;
  created_at: string;
  data_origin: "live" | "synthetic";
}

export interface LanguageService {
  provider_id: string;
  label: string;
  configured: boolean;
  live: boolean;
}

export interface LanguageGapResponse {
  setup: LanguageSetup;
  services: LanguageService[];
  can_draft: boolean;
  check: LanguageCheck | null;
  checks: CheckSummary[];
}

export interface LanguageAnswer extends Observation {
  language: AnswerLang;
  concept_id: string;
}

export type WebsiteStatus = "ok" | "problem" | "warning" | "info" | "unknown";
export type WebsiteCheckId =
  | "reachable"
  | "https"
  | "crawlers_search"
  | "crawlers_user"
  | "crawlers_grounding"
  | "crawlers_training"
  | "indexing"
  | "text"
  | "name"
  | "address"
  | "hours"
  | "markup"
  | "markup_facts"
  | "faq";

export interface WebsiteFinding {
  check: WebsiteCheckId;
  status: WebsiteStatus;
  detail: { reason?: string; kept_out?: string[]; words?: number; types?: string[]; broken?: number; wrong?: string[]; http_status?: number | null };
}

export interface CrawlerAccess {
  token: string;
  owner: string;
  purpose: "search" | "user" | "grounding" | "training";
  allowed: boolean | null;
}

export interface WebsiteCheck {
  check_id: string;
  created_at: string;
  data_origin: "live" | "synthetic";
  url: string;
  final_url: string;
  crawlers: CrawlerAccess[];
  pages: { url: string; status: string; http_status: number | null }[];
  findings: WebsiteFinding[];
}

export type MissingFact = "address" | "hours" | "closed_days" | "prices" | "services";

export interface SiteCode {
  business: string | null;
  faqs: { language: AnswerLang; html: string; json_ld: string; native_checked: boolean }[];
  missing_facts: MissingFact[];
}

export interface WebsiteResponse {
  check: WebsiteCheck | null;
  checks: CheckSummary[];
  code: SiteCode;
  last_url: string | null;
}
