import { describe, expect, it } from "vitest";
import type { Experiment, ExperimentResult, ImpactEntry } from "../../api/types";
import { fixPins, resultCase, sortExperiments, steps, unpinnedPublishes, plotAt, plotReach } from "./experimentModel";

const result = (over: Partial<ExperimentResult>): ExperimentResult => ({
  verdict: "rose_after", reason: null, clear: false, everything_moved: false, primary: null, comparison: null,
  difference: null, difference_ci95: null, confounded_by: [], dropped_providers: [], decided_at: "2026-10-20T00:00:00Z", ...over,
});

const experiment = (id: string, state: Partial<Experiment["state"]>, over: Partial<Experiment> = {}) =>
  ({
    experiment_id: id, surface: "answers", action: "video", competitor_id: null, locked_at: `2026-10-0${id}T00:00:00Z`,
    wait_days: 14, baseline_checks: 3, followup_checks: 3, ...over,
    state: { phase: "baseline", reason: null, baseline_ids: [], followup_ids: [], done_at: null, wait_until: null, deadline: null, result: null, ...state },
  }) as Experiment;

const entry = (over: Partial<ImpactEntry>) =>
  ({ ledger_id: "l", action: "video", competitor_id: null, done_at: "2026-10-05T00:00:00Z", closed_at: null, campaign_id: null, evaluation: { status: "waiting" }, ...over }) as ImpactEntry;

describe("resultCase", () => {
  it("only calls a rise clear when it beat the comparison questions", () => {
    expect(resultCase(result({ clear: true }))).toBe("rose_clear");
    expect(resultCase(result({ everything_moved: true }))).toBe("rose_everywhere");
    expect(resultCase(result({}))).toBe("rose_unclear");
    expect(resultCase(result({ verdict: "fell_after" }))).toBe("fell_unclear");
  });
  it("says why there is no result", () => {
    expect(resultCase(result({ verdict: "insufficient_data", reason: "model_changed" }))).toBe("model_changed");
    expect(resultCase(result({ verdict: "no_detectable_change" }))).toBe("no_change");
    expect(resultCase(result({ verdict: "confounded" }))).toBe("confounded");
  });
});

describe("steps", () => {
  const states = (e: Experiment) => steps(e).map((s) => s.state);
  it("follows the phase", () => {
    expect(states(experiment("1", { phase: "ready" }))).toEqual(["done", "current", "todo", "todo", "todo"]);
    expect(states(experiment("1", { phase: "decided" }))).toEqual(["done", "done", "done", "done", "done"]);
    expect(states(experiment("1", { phase: "followup" }, { wait_days: 0 }))).toEqual(["done", "done", "current", "todo"]);
  });
  it("has no current step once stopped", () => {
    expect(states(experiment("1", { phase: "stopped", baseline_ids: ["a"] }))).toEqual(["todo", "todo", "todo", "todo", "todo"]);
  });
});

describe("fixPins", () => {
  const times = new Map([["r1", Date.parse("2026-10-01T00:00:00Z")], ["r9", Date.parse("2026-10-25T00:00:00Z")]]);
  const done = {
    phase: "followup" as const, baseline_ids: ["r1"], followup_ids: ["r9"],
    done_at: "2026-10-05T00:00:00Z", wait_until: "2026-10-19T00:00:00Z",
  };
  it("draws the periods of an experiment and leaves its own ledger entry out", () => {
    const [pin, ...rest] = fixPins([entry({ experiment_id: "1" })], [experiment("1", done)], times);
    expect(rest).toEqual([]);
    expect(pin.status).toBe("experiments.phase.followup");
    expect(pin.windows.map((w) => [w.kind, (w.to - w.from) / 86_400_000])).toEqual([["before", 4], ["wait", 14], ["after", 6]]);
  });
  it("keeps web experiments, unfixed ones and undone actions off the chart", () => {
    expect(fixPins([entry({ closed_at: "2026-10-06T00:00:00Z" })], [experiment("1", done, { surface: "web" }), experiment("2", {})], times)).toEqual([]);
  });
  it("carries the change with its range, never the change alone", () => {
    const primary = { delta: 4, ci95: [1, 7] as [number, number] };
    const pins = fixPins([entry({ evaluation: { status: "rose_after", primary } as ImpactEntry["evaluation"] })], [], times);
    expect(pins[0].change).toEqual({ delta: 4, lo: 1, hi: 7 });
    const without = fixPins([entry({ evaluation: { status: "rose_after", primary: { ...primary, ci95: null } } as ImpactEntry["evaluation"] })], [], times);
    expect(without[0].change).toBeNull();
  });
});

it("lists running experiments first and pins a published campaign once", () => {
  const list = [experiment("1", {}), experiment("3", { phase: "decided" }), experiment("2", {})];
  expect(sortExperiments(list).map((e) => e.experiment_id)).toEqual(["2", "1", "3"]);
  const markers = [{ at: "", headline: "", campaignId: "a" }, { at: "", headline: "", campaignId: "b" }];
  expect(unpinnedPublishes(markers, [entry({ campaign_id: "a" })]).map((m) => m.campaignId)).toEqual(["b"]);
});

describe("the result picture", () => {
  it("has room for every value and keeps zero in the middle", () => {
    expect([plotReach([3, -4]), plotReach([21, null, -38]), plotReach([])]).toEqual([10, 40, 10]);
    expect([plotAt(0, 40), plotAt(-40, 40), plotAt(99, 40)]).toEqual([50, 0, 100]);
  });
});
