import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cancelJob, getJob, listJobs, skipJob, startRun } from "../api/client";
import type { Job, JobStatus, ProviderInfo, ProviderProgress, QuestionSet } from "../api/types";
import { useFormat, useT } from "../i18n";
import type { MessageKey } from "../i18n";
import { Details, useDetails } from "../settings/details";
import { brandHref } from "./module/modules";
import { useListFormat, useProviderLabel } from "./dashboard/helpers";
import { runCalls } from "./runMath";
import { Collapse } from "./ui/Collapse";
import { DisclosureMark } from "./ui/DisclosureMark";

const TERMINAL = new Set<JobStatus>(["completed", "partial", "failed", "cancelled", "interrupted"]);
const SKIPPABLE = new Set(["queued", "running", "waiting"]);
const SKIP_ALL = "__all__";
// Rough time per AI call. AIs run in parallel, so a run takes as long as its slowest AI. Groq's free
// tier allows 8,000 tokens a minute and an uncut answer is ~2,000, so it is paced to ~4 answers a
// minute; Qwen on Groq is capped at 1,000 output tokens a minute (about one answer).
const SECONDS_PER_CALL = 3;
const SECONDS_PER_CALL_BY_PROVIDER: Record<string, number> = { groq: 15, qwen: 60 };
const secondsPerCall = (ids: string[]) => Math.max(SECONDS_PER_CALL, ...ids.map((id) => SECONDS_PER_CALL_BY_PROVIDER[id] ?? 0));

const DEPTHS: { samples: number; label: MessageKey }[] = [
  { samples: 1, label: "dashboard.run.depth.quick" },
  { samples: 3, label: "dashboard.run.depth.standard" },
  { samples: 5, label: "dashboard.run.depth.thorough" },
];

const DONE_KEY: Partial<Record<JobStatus, MessageKey>> = {
  completed: "dashboard.run.done.completed",
  partial: "dashboard.run.done.partial",
  cancelled: "dashboard.run.done.cancelled",
  failed: "dashboard.run.done.failed",
  interrupted: "dashboard.run.done.interrupted",
};

type PanelError = { key: MessageKey; tech?: string };

const techOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function stateKey(p: ProviderProgress): { key: MessageKey; vars?: Record<string, number> } {
  switch (p.state) {
    case "waiting":
      return typeof p.wait_seconds === "number"
        ? { key: "dashboard.run.state.waiting", vars: { s: p.wait_seconds } }
        : { key: "dashboard.run.state.waitingNoTime" };
    case "skipped":
      // The structured state doesn't say who skipped; the backend's English note does
      // ("auto-skipped after 2 min without an answer").
      return { key: p.skip_reason === "auto" || (p.skip_reason == null && p.note?.toLowerCase().includes("auto")) ? "dashboard.run.state.autoSkipped" : "dashboard.run.state.skipped" };
    case "done":
      return { key: "dashboard.run.state.done" };
    case "running":
      return { key: "dashboard.run.state.running" };
    default:
      return { key: "dashboard.run.state.queued" };
  }
}

// Default view: one line ("Run a new analysis · takes about 3 minutes" and a button) with the
// choices — which AIs, how thorough, the questions — behind "Options". The call maths, model names
// and per-AI counts are for the Analytical view.
// Starts POST /brands/{key}/runs and polls GET /jobs/{id} every second.
export function RunPanel({
  brandKey,
  providers,
  questions,
  hasData,
  onComplete,
}: {
  brandKey: string;
  providers: ProviderInfo[] | null;
  questions: QuestionSet | null;
  hasData: boolean;
  onComplete: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const { showDetails } = useDetails();
  const optionsId = useId();
  const depthLabelId = useId();
  const [optionsOpen, setOptionsOpen] = useState(false);

  const configured = (providers ?? []).filter((p) => p.configured);
  const liveConfigured = configured.filter((p) => p.kind === "live");
  const labelOf = useProviderLabel(providers);

  const [provider, setProvider] = useState("auto");
  const [samples, setSamples] = useState(3);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<PanelError | null>(null);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  // Provider ids (or SKIP_ALL) with a skip request in flight, to disable their buttons.
  const [skipping, setSkipping] = useState<Set<string>>(new Set());

  // Re-attach to this brand's unfinished job after navigating away and back, so the
  // panel shows it (and blocks a duplicate run) instead of offering a fresh check.
  useEffect(() => {
    let cancelled = false;
    listJobs(brandKey)
      .then((jobs) => {
        const active = jobs.filter((j) => !TERMINAL.has(j.status)).pop();
        if (!cancelled && active) setJob((current) => current ?? active);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [brandKey]);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const jobId = job?.job_id;
  const jobDone = job ? TERMINAL.has(job.status) : true;

  useEffect(() => {
    if (!jobId || jobDone) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await getJob(jobId);
        if (cancelled) return;
        setJob(next);
        if (next.status === "completed" || next.status === "partial") onCompleteRef.current();
      } catch (err) {
        if (!cancelled) setError({ key: "dashboard.run.error.poll", tech: techOf(err) });
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, jobDone]);

  const running = !!job && !jobDone;

  async function run() {
    setStarting(true);
    setError(null);
    setSkipping(new Set());
    setConfirmCancel(false);
    try {
      // No round: the backend picks the next synthetic round itself.
      const started = await startRun(brandKey, { providers: provider, samples });
      setJob(started);
      if (started.status === "completed" || started.status === "partial") onComplete();
    } catch (err) {
      setError({ key: "dashboard.run.error.start", tech: techOf(err) });
    } finally {
      setStarting(false);
    }
  }

  async function cancel() {
    if (!job) return;
    setCancelling(true);
    try {
      setJob(await cancelJob(job.job_id));
      setConfirmCancel(false);
    } catch (err) {
      setError({ key: "dashboard.run.error.cancel", tech: techOf(err) });
    } finally {
      setCancelling(false);
    }
  }

  async function skip(providerId: string | null) {
    if (!job) return;
    const key = providerId ?? SKIP_ALL;
    setSkipping((prev) => new Set(prev).add(key));
    setError(null);
    try {
      setJob(await skipJob(job.job_id, providerId));
    } catch (err) {
      setError({ key: "dashboard.run.error.skip", tech: techOf(err) });
      setSkipping((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }

  // ---- the plan: which AIs, how deep, and the resulting number of API calls
  const ready = providers !== null && questions !== null;
  const autoIsPractice = providers !== null && liveConfigured.length === 0;
  const chosen = configured.find((p) => p.provider_id === provider);
  const practice = provider === "auto" ? autoIsPractice : chosen?.kind === "offline";
  const providerCount = provider === "auto" ? Math.max(1, liveConfigured.length) : 1;
  const nQuestions = (questions?.scored_count ?? 0) + (questions?.unscored_count ?? 0) + (questions?.fact_questions?.length ?? 0);
  const unscored = nQuestions - (questions?.scored_count ?? 0);
  const runIds = provider === "auto" ? liveConfigured.map((p) => p.provider_id) : [provider];
  const seconds = nQuestions * samples * (practice ? SECONDS_PER_CALL : secondsPerCall(runIds));
  const sources = practice ? 1 : providerCount;
  const calls = runCalls(nQuestions, samples, sources);
  // Model names are technical: only the Analytical view shows them.
  const withModel = (p: ProviderInfo) => (showDetails && p.model ? `${labelOf(p.provider_id)} (${p.model})` : labelOf(p.provider_id));
  const askModels = provider === "auto" ? liveConfigured.map(withModel) : chosen ? [withModel(chosen)] : [];
  const questionsHref = `${brandHref(brandKey, "details")}#questions`;

  const jobProviders: ProviderProgress[] = job?.providers ?? [];
  const skippingAll = skipping.has(SKIP_ALL);
  const progress = job && job.total > 0 ? Math.min(1, job.done / job.total) : 0;
  const doneKey = job && TERMINAL.has(job.status) ? DONE_KEY[job.status] : undefined;

  return (
    <section className="card dash-run" id="check" aria-labelledby="run-title">
      {!running && (
        <>
          <div className="run-line">
            <div className="run-line-text">
              <h2 id="run-title" className="run-title">
                {hasData ? t("dashboard.run.titleAgain") : t("dashboard.run.titleFirst")}
              </h2>
              <p className="run-time muted">
                {!ready
                  ? t("dashboard.run.planLoading")
                  : practice || seconds < 60
                    ? t("dashboard.run.timeShort")
                    : t.n("dashboard.run.time", Math.ceil(seconds / 60))}
              </p>
            </div>
            <div className="run-line-actions">
              <button
                type="button"
                className="link-quiet run-options-toggle"
                aria-expanded={optionsOpen}
                aria-controls={optionsId}
                onClick={() => setOptionsOpen((v) => !v)}
              >
                <DisclosureMark open={optionsOpen} />
                {t("dashboard.run.options")}
              </button>
              <button type="button" className="btn btn-primary run-go" onClick={run} disabled={starting || !ready}>
                {starting ? t("dashboard.run.starting") : hasData ? t("dashboard.run.buttonAgain") : t("dashboard.run.buttonFirst")}
              </button>
            </div>
          </div>

          <Collapse open={optionsOpen} id={optionsId}>
            <div className="run-grid">
              <label className="run-field">
                <span className="eyebrow">{t("dashboard.run.which")}</span>
                <select value={provider} onChange={(e) => setProvider(e.target.value)}>
                  <option value="auto">
                    {autoIsPractice
                      ? t("dashboard.run.whichAutoPractice")
                      : // The count, not the names: the names overflowed the select.
                        t("dashboard.run.whichAuto", { ais: liveConfigured.length })}
                  </option>
                  {configured.map((p) => (
                    <option key={p.provider_id} value={p.provider_id}>
                      {withModel(p)}
                    </option>
                  ))}
                </select>
                <Details>
                  {!practice && askModels.length > 0 && (
                    <span className="run-models">
                      {t("dashboard.run.models")}: {list(askModels)}
                    </span>
                  )}
                </Details>
              </label>
              <div className="run-field">
                <span className="eyebrow" id={depthLabelId}>
                  {t("dashboard.run.depth")}
                </span>
                <div className="segmented" role="radiogroup" aria-labelledby={depthLabelId}>
                  {DEPTHS.map((d) => {
                    const c = runCalls(nQuestions, d.samples, sources);
                    return (
                      <button
                        key={d.samples}
                        type="button"
                        role="radio"
                        aria-checked={samples === d.samples}
                        className={samples === d.samples ? "is-active" : ""}
                        onClick={() => setSamples(d.samples)}
                      >
                        {t(d.label)}
                        <Details>
                          <span className="segmented-sub">{t.n("dashboard.run.depthCalls", c, { n: fmt.number(c), x: d.samples })}</span>
                        </Details>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="run-field">
                <span className="eyebrow">{t("dashboard.run.questionsLabel")}</span>
                <span className="run-qcount">{ready ? fmt.number(nQuestions) : "—"}</span>
                <Link to={questionsHref} className="link-quiet run-edit">
                  {t("dashboard.run.editQuestions")}
                </Link>
              </div>
            </div>
            {ready && practice && <p className="muted small run-note">{t("dashboard.run.math.practice")}</p>}
          </Collapse>

          {/* The maths, for the Analytical view: questions × samples × AIs = API calls. */}
          <Details>
            <p className="run-math">
              {!ready ? (
                <span className="muted">{t("dashboard.run.planLoading")}</span>
              ) : (
                <>
                  <b>{fmt.number(nQuestions)}</b> {t.n("dashboard.run.math.questions", nQuestions)} <i>×</i> <b>{samples}</b>{" "}
                  {t.n("dashboard.run.math.samples", samples)} <i>×</i> <b>{sources}</b> {t.n("dashboard.run.math.ais", sources)}{" "}
                  <i>=</i> <b className="run-math-total">{fmt.number(calls)}</b> {t.n("dashboard.run.math.calls", calls)}
                </>
              )}
            </p>
            {ready && unscored > 0 && <p className="muted small run-note">{t.n("dashboard.run.math.unscored", unscored)}</p>}
            <p className="muted small run-note">{t("dashboard.run.depthHint")}</p>
          </Details>
        </>
      )}

      {job && running && (
        <div className="run-live">
          <p className="run-live-line">
            <strong id="run-title">{t("dashboard.run.running")}</strong>
            {job.total > 0 && (
              <span className="run-live-count">{t("dashboard.run.progress", { done: fmt.number(job.done), total: fmt.number(job.total) })}</span>
            )}
          </p>
          <div
            className="progress"
            role="progressbar"
            aria-label={t("dashboard.run.progressAria")}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={job.total > 0 ? t("dashboard.run.progress", { done: job.done, total: job.total }) : undefined}
          >
            <div className="progress-bar" style={{ transform: `scaleX(${progress})` }} />
          </div>

          {jobProviders.length > 0 && (
            <ul className="run-ais">
              {jobProviders.map((p) => {
                const frac = p.total > 0 ? Math.min(1, p.done / p.total) : 0;
                const canSkip = job.status === "running" && SKIPPABLE.has(p.state) && !skippingAll;
                const name = labelOf(p.provider_id) || p.label;
                const st = stateKey(p);
                return (
                  <li key={p.provider_id} className={`run-ai run-ai-${p.state}`}>
                    <div className="run-ai-top">
                      <span className="run-ai-name">{name}</span>
                      <Details>
                        <span className="run-ai-count mono">
                          {p.done}/{p.total}
                        </span>
                      </Details>
                      {canSkip && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => skip(p.provider_id)}
                          disabled={skipping.has(p.provider_id)}
                          aria-label={t("dashboard.run.skipAria", { ai: name })}
                        >
                          {skipping.has(p.provider_id) ? t("dashboard.run.skipping") : t("dashboard.run.skip")}
                        </button>
                      )}
                    </div>
                    <div className="progress progress-mini" aria-hidden="true">
                      <div className="progress-bar" style={{ transform: `scaleX(${frac})` }} />
                    </div>
                    <p className={`run-ai-state state-${p.state}`}>
                      {t(st.key, st.vars)}
                      {p.failed > 0 && (
                        <Details>
                          <span className="muted"> · {t.n("dashboard.run.failedCount", p.failed)}</span>
                        </Details>
                      )}
                    </p>
                    {p.note && (
                      <Details>
                        <p className="muted small run-tech" lang="en">
                          {p.note}
                        </p>
                      </Details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {jobProviders.length > 1 && <p className="muted small">{t("dashboard.run.stuckHint")}</p>}

          {confirmCancel ? (
            <div className="run-confirm" role="alertdialog" aria-labelledby={`${optionsId}-confirm`}>
              <p id={`${optionsId}-confirm`}>{t("dashboard.run.cancelConfirm")}</p>
              <div className="run-actions">
                <button type="button" className="btn btn-danger" onClick={cancel} disabled={cancelling} autoFocus>
                  {cancelling ? t("dashboard.run.cancelling") : t("dashboard.run.cancelYes")}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setConfirmCancel(false)} disabled={cancelling}>
                  {t("dashboard.run.cancelNo")}
                </button>
              </div>
            </div>
          ) : (
            <div className="run-actions">
              {job.status === "running" && (
                <button type="button" className="btn btn-secondary" onClick={() => skip(null)} disabled={skippingAll || cancelling}>
                  {skippingAll ? t("dashboard.run.finishing") : t("dashboard.run.finishNow")}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmCancel(true)} disabled={cancelling}>
                {t("dashboard.run.cancel")}
              </button>
            </div>
          )}

          <Details>
            <p className="muted small run-tech" lang="en">
              {t("dashboard.run.tech.message", { message: job.message })}
            </p>
          </Details>
        </div>
      )}

      {job && doneKey && (
        <div
          className={`alert run-result ${job.status === "failed" ? "alert-error" : job.status === "partial" ? "alert-warn" : job.status === "completed" ? "alert-ok" : ""}`}
          role="status"
        >
          {t(doneKey)}
          <Details>
            <p className="small run-tech" lang="en">
              {job.error ? t("dashboard.run.tech.error", { error: job.error }) : t("dashboard.run.tech.message", { message: job.message })}
            </p>
          </Details>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {t(error.key)}
          {error.tech && (
            <Details>
              <p className="small run-tech" lang="en">
                {t("dashboard.run.tech.error", { error: error.tech })}
              </p>
            </Details>
          )}
        </div>
      )}
    </section>
  );
}
