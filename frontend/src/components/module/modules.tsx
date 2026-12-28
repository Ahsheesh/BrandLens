import type { ExperimentSurface } from "../../api/types";
import { brandPath } from "../../shell/paths";

/** What the backend and older links call the parts of the app, and where each lives now. */
export type ModuleId = "details" | "analysis" | "gaps" | "recommendations";

const PAGE = { details: "details", analysis: "analysis", gaps: "fixes", recommendations: "fixes" } as const;

/** `/brands/<key>` (the hub) or one of its modules. */
export function brandHref(brandKey: string, module?: ModuleId): string {
  return brandPath(brandKey, module ? PAGE[module] : "");
}

/** A gap, or the answers behind one: optional run, evidence refs filter and a gap to open. */
export function gapsHref(brandKey: string, opts: { runId?: string; refs?: string[]; gapId?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.runId) q.set("run", opts.runId);
  if (opts.refs?.length) q.set("refs", opts.refs.join(","));
  if (opts.gapId) q.set("gap", opts.gapId);
  const qs = q.toString();
  return `${brandPath(brandKey, opts.refs?.length || (opts.runId && !opts.gapId) ? "answers" : "fixes")}${qs ? `?${qs}` : ""}`;
}

/** The Source Map, under Rivals: the pages AI reads before it names someone. */
export function sourcesHref(brandKey: string): string {
  return brandPath(brandKey, "sources");
}

/** Where the owner confirms the shop's facts. */
export function factsHref(brandKey: string): string {
  return `${brandPath(brandKey, "details")}#facts`;
}

/** Planned experiments, under Fixes, optionally at one of them. */
export function experimentsHref(brandKey: string, experimentId?: string): string {
  return `${brandPath(brandKey, "experiments")}${experimentId ? `?show=${encodeURIComponent(experimentId)}` : ""}`;
}

/** The form that plans a test of one suggestion. */
export function planHref(brandKey: string, surface: ExperimentSurface, recommendationId: string): string {
  return `${brandPath(brandKey, "experiments")}?${new URLSearchParams({ surface, plan: recommendationId })}`;
}
