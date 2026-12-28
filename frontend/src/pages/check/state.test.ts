import { describe, expect, it } from "vitest";
import type { Job, ProviderProgress } from "../../api/types";
import { blankTree } from "../../tree/model";
import { secondsForRun } from "../../components/runMath";
import { aiView, answersIn, changeSince, minutesLeft, quarter, revealTree, stageOf } from "./state";

const ai = (over: Partial<ProviderProgress>): ProviderProgress => ({ provider_id: "gemini", label: "Gemini", done: 0, total: 10, succeeded: 0, failed: 0, state: "queued", note: null, ...over });
const job = (over: Partial<Job>): Job => ({ job_id: "j", brand_key: "b", status: "running", message: "", done: 0, total: 20, run_id: null, error: null, ...over });

describe("stageOf", () => {
  it("shows a result only once its answers are loaded", () => {
    expect(stageOf(job({ status: "partial" }), false)).toBe("reading");
    expect(stageOf(job({ status: "completed" }), true)).toBe("result");
    expect(stageOf(job({ status: "failed" }), false)).toBe("ready");
    expect(stageOf(job({ status: "queued" }), false)).toBe("running");
  });
});

describe("aiView", () => {
  it("tells a used-up daily limit from an AI that can't be reached", () => {
    expect(aiView(ai({ state: "skipped", skip_reason: "unavailable", note: "daily quota used up, resets in about 5 h" })).mood).toBe("limit");
    expect(aiView(ai({ state: "skipped", skip_reason: "unavailable", note: "unavailable (no key)" })).mood).toBe("unavailable");
  });

  it("counts answers, not requests given up on", () => {
    const v = aiView(ai({ state: "skipped", skip_reason: "auto", done: 10, succeeded: 3 }));
    expect(v).toMatchObject({ mood: "auto", answered: 3, stopped: true, wire: "off" });
    expect(answersIn(job({ done: 14, providers: [ai({ succeeded: 3 }), ai({ succeeded: 4 })] }))).toBe(7);
    expect(quarter(job({ done: 10 }))).toBe(2);
  });
});

describe("revealTree", () => {
  it("uncovers slice by slice over the plain ring", () => {
    const result = blankTree(4);
    result.branches = result.branches.map((s) => ({ ...s, fill: 1, named: 1 }));
    expect(revealTree(result, 1, 1).branches.map((s) => [s.fill, s.heard])).toEqual([[1, 0], [0, 1], [0, 1], [0, 1]]);
    expect(revealTree(result, 1, 4).branches.every((s) => s.fill === 1)).toBe(true);
  });
});

describe("changeSince", () => {
  const trend = { status: "rose_after" as const, method: "matched" as const, direction: "up" as const, n_points: 2, segment_run_ids: [], slope: null, latest_run_id: "r2", comparison: { entity_id: "self", matched_cells: 10, overlap: 1, questions: 10, vi_before: 4, vi_after: 12, delta: 8, ci95: null, ci80: null, mde: 6, verdict: "rose_after" as const } };
  it("speaks only about this check", () => {
    expect(changeSince(trend, "r2")).toEqual({ kind: "rose", before: 4, after: 12, mde: 6 });
    expect(changeSince(trend, "r3")).toBeNull();
    expect(changeSince(undefined, "r2")).toBeNull();
  });
});

describe("time", () => {
  it("waits for enough to go on", () => {
    expect(minutesLeft({ at: 0, done: 0 }, { at: 10_000, done: 9 }, 100)).toBeNull();
    expect(minutesLeft({ at: 0, done: 0 }, { at: 60_000, done: 10 }, 40)).toBe(3);
  });

  it("is as long as the slowest AI", () => {
    expect(secondsForRun(10, 3, ["gemini", "groq"], false)).toBe(450);
    expect(secondsForRun(10, 3, ["groq"], true)).toBe(90);
  });
});
