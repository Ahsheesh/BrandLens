import { useEffect, useId, useRef, useState } from "react";
import { cancelJob, getJob, listJobs, startSourceCheck } from "../../api/client";
import type { Job, JobStatus, SourceService } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";

const ACTIVE = new Set<JobStatus>(["queued", "running"]);
const SAMPLES = [1, 2, 3];
const POLL_MS = 1000;

type PanelError = { key: MessageKey; tech: string };
const failure = (key: MessageKey, err: unknown): PanelError => ({ key, tech: err instanceof Error ? err.message : String(err) });

/** Starts a source check, shows its progress and picks up one already running for the brand. */
export function SourceCheckPanel({
  brandKey,
  services,
  questionCount,
  hasCheck,
  onDone,
}: {
  brandKey: string;
  services: SourceService[];
  questionCount: number;
  hasCheck: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const samplesLabel = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [samples, setSamples] = useState(1);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);

  // A real service first, when one has its key; practice data otherwise.
  const service =
    services.find((s) => s.provider_id === chosen) ?? services.find((s) => s.live && s.configured) ?? services.find((s) => !s.live);

  useEffect(() => {
    let cancelled = false;
    listJobs(brandKey)
      .then((jobs) => {
        const active = jobs.find((j) => j.kind === "source_check" && ACTIVE.has(j.status));
        if (!cancelled && active) setJob((current) => current ?? active);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [brandKey]);

  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const running = job !== null && ACTIVE.has(job.status);
  const jobId = job?.job_id;
  useEffect(() => {
    if (!jobId || !running) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      getJob(jobId)
        .then((next) => {
          if (cancelled) return;
          setError(null);
          setJob(next);
          if (next.status === "completed") onDoneRef.current();
        })
        .catch((err: unknown) => !cancelled && setError(failure("sources.run.error.poll", err)));
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, running]);

  function act(request: Promise<Job>, key: MessageKey) {
    setBusy(true);
    setError(null);
    request
      .then(setJob)
      .catch((err: unknown) => setError(failure(key, err)))
      .finally(() => setBusy(false));
  }

  const fraction = job && job.total > 0 ? Math.min(1, job.done / job.total) : 0;
  const requests = questionCount * samples;

  return (
    <section className="card dash-run source-run" aria-labelledby="source-run-title">
      {running ? (
        <>
          <p className="run-live-line">
            <strong id="source-run-title">{t("sources.run.running")}</strong>
            {job.total > 0 && <span className="run-live-count">{t("sources.run.progress", { done: fmt.number(job.done), total: fmt.number(job.total) })}</span>}
          </p>
          <div
            className="progress"
            role="progressbar"
            aria-label={t("sources.run.running")}
            aria-valuenow={Math.round(fraction * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="progress-bar" style={{ transform: `scaleX(${fraction})` }} />
          </div>
          <p className="source-run-foot">
            <button
              type="button"
              className="btn btn-secondary btn-small"
              disabled={busy}
              onClick={() => act(cancelJob(job.job_id), "sources.run.error.cancel")}
            >
              {t("sources.run.cancel")}
            </button>
            <span className="muted small">{t("sources.run.cancelNote")}</span>
          </p>
        </>
      ) : (
        <>
          <h2 id="source-run-title">{t(hasCheck ? "sources.run.titleAgain" : "sources.run.titleFirst")}</h2>
          <p className="muted">{t("sources.run.intro")}</p>
          <div className="source-run-grid">
            <label className="run-field">
              <span className="eyebrow">{t("sources.run.service")}</span>
              <select value={service?.provider_id ?? ""} onChange={(e) => setChosen(e.target.value)}>
                {services.map((s) => (
                  <option key={s.provider_id} value={s.provider_id} disabled={!s.configured}>
                    {!s.live ? t("sources.run.practice") : s.configured ? s.label : t("sources.run.needsKey", { service: s.label })}
                  </option>
                ))}
              </select>
            </label>
            <div className="run-field">
              <span className="eyebrow" id={samplesLabel}>
                {t("sources.run.samples")}
              </span>
              <div className="segmented" role="radiogroup" aria-labelledby={samplesLabel}>
                {SAMPLES.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={samples === n} className={samples === n ? "is-active" : ""} onClick={() => setSamples(n)}>
                    {fmt.number(n)}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !service || questionCount === 0}
              onClick={() => service && act(startSourceCheck(brandKey, { provider_id: service.provider_id, samples }), "sources.run.error.start")}
            >
              {t(service?.live ? "sources.run.start" : "sources.run.startPractice")}
            </button>
          </div>
          <p className="muted small">
            {questionCount === 0
              ? t("sources.run.noQuestions")
              : service?.live
                ? t("sources.run.cost", { questions: fmt.number(questionCount), samples: fmt.number(samples), requests: fmt.number(requests) })
                : t("sources.run.practiceNote")}
            {service?.provider_id === "tavily-groq" && <> {t("sources.note.tavily")}</>}
          </p>
        </>
      )}
      {job && (job.status === "failed" || job.status === "interrupted") && (
        <div className="alert alert-error" role="alert">
          {t("sources.run.failed")}
          {job.error && (
            <Details>
              {" "}
              <span className="small" lang="en">
                {job.error}
              </span>
            </Details>
          )}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {t(error.key)}
          <Details>
            {" "}
            <span className="small" lang="en">
              {error.tech}
            </span>
          </Details>
        </div>
      )}
    </section>
  );
}
