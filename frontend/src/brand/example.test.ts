import { describe, expect, it } from "vitest";
import { treeScore } from "../tree/model";
import { bootstrapRange, exampleChecks, questionScores } from "./example";
import { checkView, missedQuestions } from "./view";

const checks = exampleChecks();
const latest = checks[checks.length - 1];
const view = checkView(latest.snapshot, latest.answers, (id) => id);

describe("the illustration on the front page", () => {
  it("is the same every time", () => {
    expect(exampleChecks()[4].answers).toEqual(latest.answers);
  });

  it("points each mention at the name it claims", () => {
    for (const o of latest.answers)
      for (const m of o.mentions) expect(o.response_text.slice(m.char_start, m.char_end)).toBe(latest.snapshot.entities![m.entity_id]);
  });

  it("fills the dial to exactly the score", () => {
    expect(treeScore(view.model)).toBeCloseTo(view.score!, 6);
    expect(view.range![0]).toBeLessThanOrEqual(view.score!);
    expect(view.range![1]).toBeGreaterThanOrEqual(view.score!);
  });

  // The page shows five checks filling up in a row, so they must.
  it("rises from check to check", () => {
    const scores = checks.map((c) => checkView(c.snapshot, c.answers, (id) => id).score!);
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeGreaterThan(scores[i - 1]);
  });

  it("still leaves questions to win", () => {
    expect(missedQuestions(view.model).length).toBeGreaterThan(3);
  });

  it("narrows the range when more questions are asked", () => {
    const scores = questionScores(latest.answers);
    const width = (n: number) => {
      const [lo, hi] = bootstrapRange(scores, n);
      return hi - lo;
    };
    expect(width(64)).toBeLessThan(width(16));
  });
});
