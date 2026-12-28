// What a job's state means for the screen. Pure.
import type { Job, ProviderProgress, TrendVerdictV2 } from "../../api/types";
import type { TreeModel } from "../../tree/model";
import { heardTree } from "../../tree/model";

export const TERMINAL = new Set<Job["status"]>(["completed", "partial", "failed", "cancelled", "interrupted"]);

export type Stage = "ready" | "running" | "reading" | "result";

/** `read` = the finished check's answers have been loaded. */
export function stageOf(job: Job | null, read: boolean): Stage {
  if (!job) return "ready";
  if (!TERMINAL.has(job.status)) return "running";
  if (job.status === "completed" || job.status === "partial") return read ? "result" : "reading";
  return "ready";
}

export type AiMood = "waiting" | "slow" | "answering" | "done" | "you" | "auto" | "failures" | "limit" | "unavailable";

export interface AiView {
  mood: AiMood;
  /** Answers that arrived. Not `done`, which also counts requests given up on. */
  answered: number;
  total: number;
  failed: number;
  /** It stopped before it had been asked everything. */
  stopped: boolean;
  wire: "idle" | "busy" | "done" | "off";
  seconds: number | null;
}

export function aiView(p: ProviderProgress): AiView {
  let mood: AiMood = "waiting";
  if (p.state === "running") mood = "answering";
  else if (p.state === "waiting") mood = "slow";
  else if (p.state === "done") mood = "done";
  else if (p.state === "skipped") {
    // The server files a used-up daily limit under "unavailable"; only its note tells them apart.
    if (p.skip_reason === "unavailable") mood = /quota|limit|resets/i.test(p.note ?? "") ? "limit" : "unavailable";
    else mood = p.skip_reason === "auto" ? "auto" : p.skip_reason === "failures" ? "failures" : "you";
  }
  const stopped = p.state === "skipped";
  return {
    mood,
    answered: p.succeeded,
    total: p.total,
    failed: p.failed,
    stopped,
    wire: stopped ? "off" : mood === "done" ? "done" : mood === "answering" ? "busy" : "idle",
    seconds: mood === "slow" && typeof p.wait_seconds === "number" ? p.wait_seconds : null,
  };
}

/** Answers in so far. An older server sends no per-AI figures, so the job's count stands in. */
export function answersIn(job: Job): number {
  return job.providers?.length ? job.providers.reduce((n, p) => n + p.succeeded, 0) : job.done;
}

export const shareIn = (job: Job): number => (job.total > 0 ? Math.min(1, answersIn(job) / job.total) : 0);

/** Which quarter of the way it is: a screen reader hears the count when this changes. */
export const quarter = (job: Job): number => Math.floor(shareIn(job) * 4);

/** The tree while the result is uncovered: the first `open` branches show it, the rest are still unread. */
export function revealTree(result: TreeModel, share: number, open: number): TreeModel {
  const heard = heardTree(result.branches.length, share);
  return { ...result, branches: result.branches.map((p, i) => (i < open ? p : { ...p, fill: 0, rival: 0, heard: heard.branches[i].heard, named: 0, answers: [] })) };
}

export type Change = { kind: "rose" | "fell" | "lean" | "same"; before: number; after: number; mde: number | null } | { kind: "neverNamed" } | null;

/** Set this check against the one before, only when the server matched the two question by question. */
export function changeSince(trend: TrendVerdictV2 | undefined, runId: string): Change {
  const c = trend?.comparison;
  if (!trend || !c || trend.latest_run_id !== runId) return null;
  if (c.verdict === "not_named") return { kind: "neverNamed" };
  if (c.verdict === "insufficient_data" || c.vi_before === null || c.vi_after === null) return null;
  const kind = c.verdict === "rose_after" ? "rose" : c.verdict === "fell_after" ? "fell" : c.verdict === "no_detectable_change" ? "same" : "lean";
  return { kind, before: c.vi_before, after: c.vi_after, mde: c.mde };
}

/** Minutes left at the pace seen since `from`, once there is enough to go on. */
export function minutesLeft(from: { at: number; done: number }, now: { at: number; done: number }, total: number): number | null {
  const answered = now.done - from.done;
  const spent = now.at - from.at;
  if (answered < 4 || spent < 20_000) return null;
  return Math.max(1, Math.ceil(((total - now.done) * (spent / answered)) / 60_000));
}
