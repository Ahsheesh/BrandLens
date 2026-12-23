import { useEffect, useRef, useState } from "react";
import { ApiError, cancelJob, getJob, listJobs } from "../../api/client";
import type { Job, JobStatus } from "../../api/types";
import type { MessageKey } from "../../i18n";

const ACTIVE = new Set<JobStatus>(["queued", "running"]);
const POLL_MS = 1000;

export type CheckError = { key: MessageKey; tech: string };
function failure(key: MessageKey, err: unknown): CheckError {
  const tech = err instanceof Error ? err.message : String(err);
  // A 422 is a reason the reader can act on (too few requests left today, not a web address).
  return { key: err instanceof ApiError && err.status === 422 ? "common.check.error.refused" : key, tech };
}

export interface CheckJob {
  job: Job | null;
  running: boolean;
  busy: boolean;
  error: CheckError | null;
  start(request: () => Promise<Job>): void;
  cancel(): void;
}

/** One background check of a brand: starts it, follows it, and picks up one already running. */
export function useCheckJob(brandKey: string, kind: NonNullable<Job["kind"]>, onDone: () => void): CheckJob {
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CheckError | null>(null);

  useEffect(() => {
    let cancelled = false;
    listJobs(brandKey)
      .then((jobs) => {
        const active = jobs.find((j) => j.kind === kind && ACTIVE.has(j.status));
        if (!cancelled && active) setJob((current) => current ?? active);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [brandKey, kind]);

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
        .catch((err: unknown) => !cancelled && setError(failure("common.check.error.poll", err)));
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

  return {
    job,
    running,
    busy,
    error,
    start: (request) => act(request(), "common.check.error.start"),
    cancel: () => job && act(cancelJob(job.job_id), "common.check.error.cancel"),
  };
}
