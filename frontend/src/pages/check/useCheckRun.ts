// Starting a check and following it: start, poll every second, skip an AI, cancel, and re-attach to
// an unfinished one after leaving the page.
import { useEffect, useRef, useState } from "react";
import { ApiError, cancelJob, getJob, listJobs, skipJob, startRun } from "../../api/client";
import type { Job, StartRunRequest } from "../../api/types";
import type { MessageKey } from "../../i18n";
import { TERMINAL } from "./state";

const SKIP_ALL = "__all__";

export type RunError = { key: MessageKey; tech?: string };
const techOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function useCheckRun(brandKey: string, onComplete: () => void) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<RunError | null>(null);
  const [starting, setStarting] = useState(false);
  // Whether we have yet heard if a check is already under way.
  const [checking, setChecking] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  // Provider ids (or SKIP_ALL) with a skip request in flight.
  const [skipping, setSkipping] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    listJobs(brandKey)
      .then((jobs) => {
        // One still going is picked up again; one the server cut off is said so.
        const last = jobs.filter((j) => (j.kind ?? "analysis") === "analysis").pop();
        if (!cancelled && last && (!TERMINAL.has(last.status) || last.status === "interrupted")) setJob((current) => current ?? last);
      })
      .catch(() => {})
      .finally(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
  }, [brandKey]);

  const done = useRef(onComplete);
  useEffect(() => {
    done.current = onComplete;
  }, [onComplete]);

  const jobId = job?.job_id;
  const finished = job ? TERMINAL.has(job.status) : true;

  useEffect(() => {
    if (!jobId || finished) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await getJob(jobId);
        if (cancelled) return;
        setJob(next);
        setError(null);
        if (next.status === "completed" || next.status === "partial") done.current();
      } catch (err) {
        if (cancelled) return;
        // A server that restarted no longer knows the job.
        if (err instanceof ApiError && err.status === 404) setJob((j) => j && { ...j, status: "interrupted" });
        else setError({ key: "live.error.poll", tech: techOf(err) });
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, finished]);

  return {
    job,
    error,
    starting,
    checking,
    cancelling,
    running: !!job && !finished,
    skippingAll: skipping.has(SKIP_ALL),
    isSkipping: (id: string) => skipping.has(id),
    reset: () => setJob(null),
    async start(body: StartRunRequest) {
      setStarting(true);
      setError(null);
      setSkipping(new Set());
      try {
        // No round: the backend picks the next synthetic round itself.
        const started = await startRun(brandKey, body);
        setJob(started);
        if (started.status === "completed" || started.status === "partial") done.current();
      } catch (err) {
        setError({ key: err instanceof ApiError && err.status === 0 ? "live.error.offline" : "live.error.start", tech: techOf(err) });
      } finally {
        setStarting(false);
      }
    },
    async cancel() {
      if (!job) return;
      setCancelling(true);
      try {
        setJob(await cancelJob(job.job_id));
      } catch (err) {
        setError({ key: "live.error.cancel", tech: techOf(err) });
      } finally {
        setCancelling(false);
      }
    },
    async skip(providerId: string | null) {
      if (!job) return;
      const key = providerId ?? SKIP_ALL;
      setSkipping((prev) => new Set(prev).add(key));
      setError(null);
      try {
        setJob(await skipJob(job.job_id, providerId));
      } catch (err) {
        setError({ key: "live.error.skip", tech: techOf(err) });
        setSkipping((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
  };
}
