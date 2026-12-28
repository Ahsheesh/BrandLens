// Pure helpers for planned experiments: which words a state or a result gets, and what the trend
// chart draws. The backend decides every verdict; nothing here judges a number.
import type { Experiment, ExperimentResult, ImpactEntry, ImpactStatus } from "../../api/types";
import type { MessageKey } from "../../i18n";
import type { PublishMarker } from "../campaign/trendMarkers";
import { VERDICT_KEY } from "../dashboard/visibility";

export const MIN_TARGETS = 6;
export const MIN_COMPARISON = 4;

export const isActive = (e: Experiment): boolean => e.state.phase !== "decided" && e.state.phase !== "stopped";

/** Running ones first, then the newest. */
export function sortExperiments(list: Experiment[]): Experiment[] {
  return [...list].sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || b.locked_at.localeCompare(a.locked_at));
}

export type ResultCase =
  | "no_checks" | "model_changed" | "too_few_matches" | "confounded" | "not_named" | "no_change" | "leaning_up" | "leaning_down"
  | "rose_clear" | "rose_everywhere" | "rose_unclear" | "fell_clear" | "fell_everywhere" | "fell_unclear";

/** Which sentence a result gets. A rise is only presented without a caveat when it was also clearly
 * larger than on the comparison questions. */
export function resultCase(r: ExperimentResult): ResultCase {
  switch (r.verdict) {
    case "insufficient_data":
      return r.reason ?? "too_few_matches";
    case "no_detectable_change":
      return "no_change";
    case "rose_after":
    case "fell_after": {
      const way = r.verdict === "rose_after" ? "rose" : "fell";
      return `${way}_${r.clear ? "clear" : r.everything_moved ? "everywhere" : "unclear"}`;
    }
    default:
      return r.verdict;
  }
}

/** The short pill for a verdict. */
export function verdictPill(v: ExperimentResult["verdict"] | ImpactStatus): MessageKey {
  switch (v) {
    case "confounded":
      return "dashboard.impact.status.confounded";
    case "waiting":
      return "dashboard.impact.status.waiting";
    case "no_baseline":
      return "dashboard.impact.status.no_baseline";
    case "baseline_reused":
      return "dashboard.impact.status.baseline_reused";
    default:
      return VERDICT_KEY[v];
  }
}

export type StepId = "before" | "fix" | "wait" | "after" | "result";
export interface Step {
  id: StepId;
  state: "done" | "current" | "todo";
}

/** The five steps of an experiment, for its progress line. A stopped one keeps what it had done. */
export function steps(e: Experiment): Step[] {
  const { phase, baseline_ids, done_at } = e.state;
  const ids: StepId[] = e.wait_days > 0 ? ["before", "fix", "wait", "after", "result"] : ["before", "fix", "after", "result"];
  const current: Partial<Record<Experiment["state"]["phase"], StepId>> = {
    baseline: "before", ready: "fix", waiting: "wait", followup: "after",
  };
  const at = current[phase];
  const reached = phase === "decided" ? ids.length : at ? ids.indexOf(at) : done_at ? 2 : baseline_ids.length >= e.baseline_checks ? 1 : 0;
  return ids.map((id, i) => ({ id, state: i < reached ? "done" : id === at ? "current" : "todo" }));
}

/** A stretch of time on the trend chart, in ms. */
export interface TimeWindow {
  kind: "before" | "wait" | "after";
  from: number;
  to: number;
}

/** One fix pinned on the trend chart, with what was measured after it. */
export interface FixPin {
  id: string;
  at: string;
  action: string;
  competitorId: string | null;
  status: MessageKey;
  change: { delta: number; lo: number; hi: number } | null;
  windows: TimeWindow[];
}

const measured = (c: { delta: number | null; ci95: [number, number] | null } | null | undefined): FixPin["change"] =>
  c && c.delta !== null && c.ci95 ? { delta: c.delta, lo: c.ci95[0], hi: c.ci95[1] } : null;

/**
 * Every finished fix that belongs on the Visibility Index chart, oldest first: planned experiments
 * with their before / wait / after periods, then other finished actions. Experiments on source
 * checks are left out: they measure a different number.
 * `checkTimes`: when each run finished (ms), by run id.
 */
export function fixPins(entries: ImpactEntry[], experiments: Experiment[], checkTimes: ReadonlyMap<string, number>): FixPin[] {
  const pins: FixPin[] = [];
  for (const e of experiments) {
    const { state } = e;
    if (e.surface !== "answers" || !state.done_at) continue;
    const done = Date.parse(state.done_at);
    const wait = Date.parse(state.wait_until ?? state.done_at);
    const times = (ids: string[]) => ids.flatMap((id) => checkTimes.get(id) ?? []);
    const first = Math.min(done, ...times(state.baseline_ids));
    const last = Math.max(wait, ...times(state.followup_ids));
    const windows: TimeWindow[] = [
      { kind: "before", from: first, to: done },
      { kind: "wait", from: done, to: wait },
      { kind: "after", from: wait, to: last },
    ];
    pins.push({
      id: e.experiment_id,
      at: state.done_at,
      action: e.action,
      competitorId: e.competitor_id,
      status: state.result ? verdictPill(state.result.verdict) : `experiments.phase.${state.phase}`,
      change: measured(state.result?.primary),
      windows: windows.filter((w) => w.to > w.from),
    });
  }
  for (const e of entries) {
    if (e.experiment_id || e.closed_at) continue;
    pins.push({
      id: e.ledger_id,
      at: e.done_at,
      action: e.action,
      competitorId: e.competitor_id,
      status: verdictPill(e.evaluation.status),
      change: measured(e.evaluation.primary),
      windows: [],
    });
  }
  return pins.sort((a, b) => a.at.localeCompare(b.at));
}

/** Publish markers whose campaign isn't already pinned as a fix. */
export function unpinnedPublishes(markers: PublishMarker[], entries: ImpactEntry[]): PublishMarker[] {
  const pinned = new Set(entries.filter((e) => !e.closed_at).map((e) => e.campaign_id));
  return markers.filter((m) => !pinned.has(m.campaignId));
}

/** The symmetric axis of the result picture, in score points: wide enough for every range and the
 * smallest change that would show, rounded up to the next ten. */
export function plotReach(values: (number | null | undefined)[]): number {
  const widest = Math.max(0, ...values.map((v) => Math.abs(v ?? 0)));
  return Math.max(10, Math.ceil(widest / 10) * 10);
}

/** Where a value sits on that axis, in percent. */
export const plotAt = (value: number, reach: number): number => 50 + (Math.max(-reach, Math.min(reach, value)) / reach) * 50;
