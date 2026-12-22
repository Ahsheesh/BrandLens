import type {
  CallSummary,
  Schedule,
  ScheduleRequest,
  ProviderUsage,
  AccountStatus,
  BoardState,
  Campaign,
  ChannelId,
  ChannelStatus,
  CreateCampaignResponse,
  DeliverablePatch,
  RegenerateImageRequest,
  VariantPatch,
  BrandDeleteResponse,
  BrandFacts,
  BrandFactsInput,
  BrandProfile,
  BrandSummary,
  CreateBrandRequest,
  Experiment,
  ExperimentPlan,
  ExperimentRequest,
  ImpactResponse,
  Job,
  Observation,
  ObservationsResponse,
  ProviderInfo,
  QuestionInput,
  QuestionSet,
  RivalChoice,
  RivalsResponse,
  Snapshot,
  StartRunRequest,
  TrendVerdict,
  TruthCheck,
  UpdateBrandRequest,
  WeeklyBrief,
  LanguageAnswer,
  LanguageGapResponse,
  LanguageSetup,
  LanguageSetupInput,
  SourceAnswer,
  SourceMapResponse,
  SourceService,
  WebsiteResponse,
} from "./types";

import { toast } from "../components/Toaster";
import { getT } from "../i18n";
import type { Lang } from "../i18n";

// Default "/api": the Vite dev proxy (vite.config.ts) or nginx strips the
// prefix and forwards to the FastAPI backend (docs/CONTRACT.md §7).
const API_BASE: string = import.meta.env.VITE_API_BASE ?? "/api";

export class ApiError extends Error {
  status: number;
  /** A stable reason the UI can word itself, on the endpoints that send one. */
  code: string | null;

  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// FastAPI errors come back as {detail: string} or {detail: [{loc, msg}]}.
function describeDetail(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("detail" in body)) return null;
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail === "object" && "message" in detail) return String((detail as { message: unknown }).message);
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        if (d && typeof d === "object" && "msg" in d) {
          const loc = Array.isArray((d as { loc?: unknown }).loc)
            ? ((d as { loc: unknown[] }).loc.filter((p) => p !== "body").join("."))
            : "";
          return loc ? `${loc}: ${(d as { msg: string }).msg}` : (d as { msg: string }).msg;
        }
        return String(d);
      })
      .join("; ");
  }
  return null;
}

// Free-tier hosting (Render) puts the backend to sleep when idle, and the first request then takes
// ~30s to wake it. If nothing has answered yet and a request is this slow, say so once.
const WAKE_NOTICE_MS = 4000;
let serverAnswered = false;
let wakeNoticeShown = false;

/** The active UI language's t(), for messages built outside React (from <html lang>). */
function pageT() {
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "en";
  return getT((lang === "hi" || lang === "mr" ? lang : "en") as Lang);
}

function showWakeNotice() {
  if (serverAnswered || wakeNoticeShown) return;
  wakeNoticeShown = true;
  toast(pageT()("common.serverWaking"));
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  // Plain setTimeout (not window.*): the client also runs under node in the unit tests.
  const wake = serverAnswered ? undefined : setTimeout(showWakeNotice, WAKE_NOTICE_MS);
  try {
    res = await fetch(`${API_BASE}${path}`, init);
    serverAnswered = true;
  } catch {
    // The dev hint names the local port; a visitor on the hosted app just gets the plain sentence.
    const hint = import.meta.env.DEV ? " (Is the backend running on :8000?)" : "";
    throw new ApiError(0, pageT()("common.offline") + hint);
  } finally {
    clearTimeout(wake);
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    let code: string | null = null;
    try {
      const body = (await res.json()) as { detail?: { code?: unknown } } | null;
      if (typeof body?.detail?.code === "string") code = body.detail.code;
      const described = describeDetail(body);
      if (described) message = described;
    } catch {
      // non-JSON error body; keep the status line
    }
    throw new ApiError(res.status, message, code);
  }
  return res.json() as Promise<T>;
}

function getJson<T>(path: string): Promise<T> {
  return request<T>(path);
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function putJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}


const b = encodeURIComponent;

export function listBrands(): Promise<BrandSummary[]> {
  return getJson("/brands");
}

export function createBrand(spec: CreateBrandRequest): Promise<BrandSummary> {
  return postJson("/brands", spec);
}

/** Delete a user-created brand and its stored runs/snapshots. Sample brands can't be deleted
 * (the backend returns 403). */
export function deleteBrand(brandKey: string): Promise<BrandDeleteResponse> {
  latestCache.delete(brandKey);
  return lockable("DELETE", `/brands/${b(brandKey)}`);
}

/** Full saved profile (category, cities, competitors, aliases…). */
export function getBrand(brandKey: string): Promise<BrandProfile> {
  return getJson(`/brands/${b(brandKey)}`);
}

/** Edit a user-created brand (403 for a sample brand). Changing competitors/aliases starts a new
 * comparability segment, so the trend restarts. */
export function updateBrand(brandKey: string, body: UpdateBrandRequest): Promise<BrandProfile> {
  return putJson(`/brands/${b(brandKey)}`, body);
}

/** Recommendation board column/order per suggestion group (empty `cards` when never saved). */
export function getBoard(brandKey: string): Promise<BoardState> {
  return getJson(`/brands/${b(brandKey)}/board`);
}

export function saveBoard(brandKey: string, board: BoardState): Promise<BoardState> {
  return putJson(`/brands/${b(brandKey)}/board`, board);
}

export function listProviders(): Promise<ProviderInfo[]> {
  return getJson("/providers");
}

/** Calls, failures and tokens per AI over every stored run, with each one's published free-tier cap (AC-11). */
export function getProviderUsage(): Promise<ProviderUsage[]> {
  return getJson("/providers/usage");
}

// Last latest-snapshot seen per brand, so the brand hub can draw the centre card on the very first
// frame of the list → hub view transition (no loading flash mid-morph).
const latestCache = new Map<string, Snapshot>();

/** The most recently fetched latest snapshot for a brand, if any (synchronous; may be stale). */
export function peekLatestSnapshot(brandKey: string): Snapshot | undefined {
  return latestCache.get(brandKey);
}

export async function getLatestSnapshot(brandKey: string): Promise<Snapshot> {
  const snap = await getJson<Snapshot>(`/brands/${b(brandKey)}/snapshots/latest`);
  latestCache.set(brandKey, snap);
  return snap;
}

export function getSnapshots(brandKey: string): Promise<Snapshot[]> {
  return getJson<Snapshot[]>(`/brands/${b(brandKey)}/snapshots`);
}

/** AC-8 trend verdict (0-100 scale). The newest snapshot from getSnapshots/getLatestSnapshot
 * already carries the same object as `trend_verdict`. */
export function getTrend(brandKey: string): Promise<TrendVerdict> {
  return getJson(`/brands/${b(brandKey)}/trend`);
}

/** Metrics v2 impact ledger: each completed action and the measured change after it. */
export function getImpact(brandKey: string): Promise<ImpactResponse> {
  return getJson<ImpactResponse>(`/brands/${b(brandKey)}/impact`);
}

/** The weekly brief: what changed, what is wrong and the one next step. Calls no AI. */
export function getBrief(brandKey: string): Promise<WeeklyBrief> {
  return getJson(`/brands/${b(brandKey)}/brief`);
}

/** Planned experiments, oldest first, each with where it stands. */
export function listExperiments(brandKey: string): Promise<Experiment[]> {
  return getJson(`/brands/${b(brandKey)}/experiments`);
}

/** A complete plan for testing one fix, not saved. A 422's `code` says why a fix can't be tested. */
export function planExperiment(brandKey: string, body: ExperimentRequest): Promise<ExperimentPlan> {
  return postJson(`/brands/${b(brandKey)}/experiments/plan`, body);
}

/** Locks the plan: it can't be edited afterwards, only stopped. */
export function startExperiment(brandKey: string, body: ExperimentRequest): Promise<Experiment> {
  return lockable("POST", `/brands/${b(brandKey)}/experiments`, body);
}

export function recordFix(brandKey: string, experimentId: string): Promise<Experiment> {
  return postJson(`/brands/${b(brandKey)}/experiments/${b(experimentId)}/fix`, {});
}

export function stopExperiment(brandKey: string, experimentId: string): Promise<Experiment> {
  return postJson(`/brands/${b(brandKey)}/experiments/${b(experimentId)}/stop`, {});
}

/** Download URL of a run's verifiable bundle (zip; scripts/verify_bundle.py re-checks it). */
export function bundleUrl(brandKey: string, runId: string): string {
  return `${API_BASE}/brands/${b(brandKey)}/snapshots/${b(runId)}/bundle`;
}

export async function getObservations(brandKey: string, runId: string): Promise<ObservationsResponse> {
  const raw = await getJson<unknown>(`/brands/${b(brandKey)}/snapshots/${b(runId)}/observations`);
  // Contract §7 says "raw_observations[] + entities"; accept the plausible shapes.
  if (Array.isArray(raw)) return { observations: raw as Observation[], entities: {} };
  const obj = (raw ?? {}) as Record<string, unknown>;
  const observations = (obj.raw_observations ?? obj.observations ?? []) as Observation[];
  const entities = (obj.entities ?? {}) as Record<string, string>;
  return { observations, entities };
}

export function startRun(brandKey: string, body: StartRunRequest): Promise<Job> {
  return lockable("POST", `/brands/${b(brandKey)}/runs`, body);
}

export function getJob(jobId: string): Promise<Job> {
  return getJson(`/jobs/${b(jobId)}`);
}

export function listJobs(brandKey: string): Promise<Job[]> {
  return getJson(`/jobs?brand_key=${b(brandKey)}`);
}

export function cancelJob(jobId: string): Promise<Job> {
  return lockable("POST", `/jobs/${b(jobId)}/cancel`, {});
}

/** Skip one provider's remaining calls, or (null) every remaining call and score what was collected. */
export function skipJob(jobId: string, providerId: string | null): Promise<Job> {
  return lockable("POST", `/jobs/${b(jobId)}/skip`, { provider_id: providerId });
}

/** The brand's recurring run, or null when it has none. */
export function getSchedule(brandKey: string): Promise<Schedule | null> {
  return getJson(`/brands/${b(brandKey)}/schedule`);
}

export function saveSchedule(brandKey: string, body: ScheduleRequest): Promise<Schedule> {
  return lockable("PUT", `/brands/${b(brandKey)}/schedule`, body);
}

/** Per AI: requests, retries, errors, latency and list-price cost of one run. */
export async function getRunCalls(brandKey: string, runId: string): Promise<CallSummary[]> {
  const res = await getJson<{ summary: CallSummary[] }>(`/brands/${b(brandKey)}/snapshots/${b(runId)}/calls`);
  return res.summary;
}

export function getQuestions(brandKey: string): Promise<QuestionSet> {
  return getJson(`/brands/${b(brandKey)}/questions`);
}

export function saveQuestions(brandKey: string, questions: QuestionInput[]): Promise<QuestionSet> {
  return lockable("PUT", `/brands/${b(brandKey)}/questions`, { questions });
}

export function resetQuestions(brandKey: string): Promise<QuestionSet> {
  return lockable("DELETE", `/brands/${b(brandKey)}/questions`);
}

/** Facts the owner confirmed (Truth Check). */
export function getFacts(brandKey: string): Promise<BrandFacts> {
  return getJson(`/brands/${b(brandKey)}/facts`);
}

export function saveFacts(brandKey: string, facts: BrandFactsInput): Promise<BrandFacts> {
  return lockable("PUT", `/brands/${b(brandKey)}/facts`, facts);
}

/** One run's stored answers compared with the confirmed facts. Calls no AI. */
export function getTruthCheck(brandKey: string, runId: string): Promise<TruthCheck> {
  return getJson(`/brands/${b(brandKey)}/truth-check?run=${b(runId)}`);
}

/** Businesses the latest answers name that the brand doesn't track. */
export function getRivals(brandKey: string): Promise<RivalsResponse> {
  return getJson(`/brands/${b(brandKey)}/rivals`);
}

export function chooseRival(brandKey: string, name: string, choice: RivalChoice): Promise<RivalsResponse> {
  return lockable("POST", `/brands/${b(brandKey)}/rivals`, { name, choice });
}

// ---------------------------------------------------------------------------
// Campaign Studio (PRD §11.5 / AC-10)
// ---------------------------------------------------------------------------

/** Header the backend checks on approve / publish / delete (ADMIN_TOKEN). */
export const ADMIN_HEADER = "X-Admin-Token";

/** JSON request with the admin token header; an empty token sends no header (server without ADMIN_TOKEN). */
function adminJson<T>(method: string, path: string, token: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers[ADMIN_HEADER] = token;
  return request<T>(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

/**
 * The demo lock (backend: ADMIN_TOKEN set). Costly or destructive routes — real-AI runs, hosted
 * campaign drafting, brand deletion, the sample brands' questions — answer 401 without the token.
 * The app registers a handler (AdminLockPrompt) that holds the tab's token and asks for it.
 */
export interface AdminLockHandler {
  /** The token stored for this tab, if any. */
  token(): string | null;
  /** Ask the user; resolves to the token, or null when they cancel. `rejected`: one was sent and refused. */
  ask(rejected: boolean): Promise<string | null>;
}

let lockHandler: AdminLockHandler | null = null;

export function setAdminLockHandler(handler: AdminLockHandler | null): void {
  lockHandler = handler;
}

/** A request the demo lock may gate: sends the stored token, and on a 401 asks for it and retries. */
async function lockable<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = lockHandler?.token() ?? "";
  for (let attempt = 0; ; attempt++) {
    try {
      return await adminJson<T>(method, path, token, body);
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401 || !lockHandler || attempt >= 3) throw err;
      const answer = await lockHandler.ask(token !== "");
      if (answer === null) throw new ApiError(401, pageT()("common.lock.cancelled"));
      token = answer;
    }
  }
}

const campaignPath = (brandKey: string, campaignId: string) => `/brands/${b(brandKey)}/campaigns/${b(campaignId)}`;

/** Every channel adapter: connected / export only / disabled, with detail and quota. */
export function listChannels(): Promise<ChannelStatus[]> {
  return getJson("/channels");
}

/** The services that can answer with web search on, practice data included. */
export function listSourceServices(): Promise<SourceService[]> {
  return getJson("/source-services");
}

/** The Source Map: one source check (default: the newest) and the list of all of them. */
export function getSourceMap(brandKey: string, checkId?: string | null): Promise<SourceMapResponse> {
  return getJson(`/brands/${b(brandKey)}/source-map${checkId ? `?check_id=${b(checkId)}` : ""}`);
}

export function getSourceAnswers(brandKey: string, checkId: string): Promise<SourceAnswer[]> {
  return getJson(`/brands/${b(brandKey)}/source-map/${b(checkId)}/answers`);
}

/** Asks the brand's questions with web search on (202): poll getJob, then getSourceMap. */
export function startSourceCheck(brandKey: string, body: { provider_id: string; samples: number }): Promise<Job> {
  return lockable("POST", `/brands/${b(brandKey)}/source-map`, body);
}

/** The language gap: the questions and names in Hindi and Marathi, and one check (default: the newest). */
export function getLanguages(brandKey: string, checkId?: string | null): Promise<LanguageGapResponse> {
  return getJson(`/brands/${b(brandKey)}/languages${checkId ? `?check_id=${b(checkId)}` : ""}`);
}

export function saveLanguages(brandKey: string, body: LanguageSetupInput): Promise<LanguageSetup> {
  return lockable("PUT", `/brands/${b(brandKey)}/languages`, body);
}

/** AI drafts for whatever is missing. Nothing is saved. */
export function draftLanguages(brandKey: string): Promise<LanguageSetupInput> {
  return lockable("POST", `/brands/${b(brandKey)}/languages/draft`);
}

export function getLanguageAnswers(brandKey: string, checkId: string): Promise<LanguageAnswer[]> {
  return getJson(`/brands/${b(brandKey)}/languages/${b(checkId)}/answers`);
}

/** Asks the questions in three languages (202): poll getJob, then getLanguages. */
export function startLanguageCheck(brandKey: string, body: { provider_id: string; samples: number }): Promise<Job> {
  return lockable("POST", `/brands/${b(brandKey)}/languages/check`, body);
}

/** The website check (default: the newest) and the code built from the confirmed facts. */
export function getWebsite(brandKey: string, checkId?: string | null): Promise<WebsiteResponse> {
  return getJson(`/brands/${b(brandKey)}/website${checkId ? `?check_id=${b(checkId)}` : ""}`);
}

/** Reads the site (202): poll getJob, then getWebsite. Without a url, a made-up practice site. */
export function startWebsiteCheck(brandKey: string, url?: string): Promise<Job> {
  return lockable("POST", `/brands/${b(brandKey)}/website`, url ? { url } : {});
}

export function listCampaigns(brandKey: string): Promise<Campaign[]> {
  return getJson(`/brands/${b(brandKey)}/campaigns`);
}

/** Starts drafting a campaign for one recommendation (202): the campaign comes back "generating"
 * with its job; poll getJob until terminal, then getCampaign. */
export function createCampaign(brandKey: string, recommendationId: string): Promise<CreateCampaignResponse> {
  return lockable("POST", `/brands/${b(brandKey)}/campaigns`, { recommendation_id: recommendationId });
}

export function getCampaign(brandKey: string, campaignId: string): Promise<Campaign> {
  return getJson(campaignPath(brandKey, campaignId));
}

/** Edit one channel's copy. Editing an approved campaign revokes the approval. */
export function patchVariant(brandKey: string, campaignId: string, channel: ChannelId, patch: VariantPatch): Promise<Campaign> {
  return request(`${campaignPath(brandKey, campaignId)}/variants/${b(channel)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function updateDeliverable(
  brandKey: string,
  campaignId: string,
  index: number,
  patch: DeliverablePatch,
): Promise<Campaign> {
  return postJson(`${campaignPath(brandKey, campaignId)}/deliverables/${index}`, patch);
}

export function regenerateImage(brandKey: string, campaignId: string, body: RegenerateImageRequest): Promise<Campaign> {
  return lockable("POST", `${campaignPath(brandKey, campaignId)}/regenerate-image`, body);
}

export function approveCampaign(brandKey: string, campaignId: string, token: string): Promise<Campaign> {
  return adminJson("POST", `${campaignPath(brandKey, campaignId)}/approve`, token, {});
}

export function publishCampaign(brandKey: string, campaignId: string, channels: ChannelId[], token: string): Promise<Campaign> {
  return adminJson("POST", `${campaignPath(brandKey, campaignId)}/publish`, token, { channels });
}

export function deleteCampaign(brandKey: string, campaignId: string, token: string): Promise<unknown> {
  return adminJson("DELETE", campaignPath(brandKey, campaignId), token);
}

/** Direct link to the export pack (images + copy + deliverables). */
export function campaignExportUrl(brandKey: string, campaignId: string): string {
  return `${API_BASE}${campaignPath(brandKey, campaignId)}/export.zip`;
}

/** URL of a generated image (Asset.path is relative to the media root). */
export function mediaUrl(path: string, version?: string): string {
  const clean = path.split("/").map(encodeURIComponent).join("/");
  return `${API_BASE}/media/${clean}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
}

// ---------------------------------------------------------------------------
// Per-brand connected accounts (Details → Connected accounts). Responses never carry secrets.
// ---------------------------------------------------------------------------

/** One pickable Page / organisation / location after an OAuth sign-in (`connect_choose`). */
export interface AccountChoice {
  id: string;
  name: string;
  kind: string;
}

/** POST …/test: a cheap read-only call against the platform. */
export interface AccountTestResult {
  ok: boolean;
  detail: string;
}

const accountPath = (brandKey: string, channel: ChannelId) => `/brands/${b(brandKey)}/accounts/${b(channel)}`;

export function listAccounts(brandKey: string): Promise<AccountStatus[]> {
  return getJson(`/brands/${b(brandKey)}/accounts`);
}

/** Manual entry: the guided form's fields (ids and tokens), stored encrypted server-side. */
export function saveAccount(brandKey: string, channel: ChannelId, fields: Record<string, string>, token: string): Promise<AccountStatus> {
  return adminJson("PUT", accountPath(brandKey, channel), token, { fields });
}

export function disconnectAccount(brandKey: string, channel: ChannelId, token: string): Promise<AccountStatus> {
  return adminJson("DELETE", accountPath(brandKey, channel), token);
}

export function testAccount(brandKey: string, channel: ChannelId, token: string): Promise<AccountTestResult> {
  return adminJson("POST", `${accountPath(brandKey, channel)}/test`, token, {});
}

/** Starts the platform's sign-in; the caller then sends the browser to `authorize_url`. */
export function startAccountOAuth(brandKey: string, channel: ChannelId, token: string, returnTo?: string): Promise<{ authorize_url: string }> {
  return adminJson("POST", `${accountPath(brandKey, channel)}/oauth/start`, token, returnTo ? { return_to: returnTo } : {});
}

export function listAccountChoices(brandKey: string, channel: ChannelId): Promise<AccountChoice[]> {
  return getJson(`${accountPath(brandKey, channel)}/choices`);
}

export function chooseAccount(brandKey: string, channel: ChannelId, id: string, token: string): Promise<AccountStatus> {
  return adminJson("POST", `${accountPath(brandKey, channel)}/choose`, token, { id });
}

// ---------------------------------------------------------------------------
// Campaign Studio: channel status for one brand
// ---------------------------------------------------------------------------

/** Channel status as this brand would post (its own connected accounts first, then the server's
 * shared credentials). Falls back to the brand-agnostic GET /channels on an older backend (404). */
export async function listBrandChannels(brandKey: string): Promise<ChannelStatus[]> {
  try {
    return await getJson<ChannelStatus[]>(`/brands/${b(brandKey)}/channels`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return listChannels();
    throw err;
  }
}

/** One channel's dry run (POST …/preflight): what publishing would do now, and why. */
export interface PreflightPlan {
  channel: ChannelId;
  action: "publish" | "export" | "blocked";
  detail: string;
  image_url: string | null;
  has_image: boolean;
}

/** Dry run of publish: contacts no platform, logs nothing, needs no admin token. Resolves to null
 * on an older backend without the endpoint (404/405). */
export async function preflightCampaign(brandKey: string, campaignId: string, channels: ChannelId[]): Promise<PreflightPlan[] | null> {
  try {
    return await postJson<PreflightPlan[]>(`${campaignPath(brandKey, campaignId)}/preflight`, { channels });
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) return null;
    throw err;
  }
}
