import { describe, expect, it } from "vitest";
import type { AccountStatus, BrandFacts, BrandProfile, QuestionSet, Schedule } from "../../api/types";
import { setupSteps } from "./setup";

const profile = { category: "vada pav outlet", cities: ["Mumbai"], competitors: ["Ashok Vada Pav"] } as BrandProfile;
const nothing = { profile: null, questions: null, facts: null, accounts: null, schedule: null };
const done = (input: Parameters<typeof setupSteps>[0]) => setupSteps(input).filter((s) => s.done).map((s) => s.step);

describe("how ready a business is", () => {
  it("counts nothing before anything has loaded", () => expect(done(nothing)).toEqual([]));

  it("counts what is really there", () => {
    expect(done({ ...nothing, profile, questions: { scored_count: 17 } as QuestionSet })).toEqual(["profile", "rivals", "questions"]);
    expect(done({ ...nothing, facts: { address: "", areas: [], hours: null, prices: [], services: [] } as unknown as BrandFacts })).toEqual([]);
    expect(done({ ...nothing, facts: { address: "Dadar", areas: [], hours: null, prices: [], services: [] } as unknown as BrandFacts })).toEqual(["facts"]);
    expect(done({ ...nothing, accounts: [{ state: "not_connected" }, { state: "connected" }] as AccountStatus[], schedule: { enabled: true } as Schedule })).toEqual(["accounts", "schedule"]);
  });
});
