import { describe, expect, it } from "vitest";
import type { MetricsV2, Observation } from "../api/types";
import { blankTree, buildTree, treeCounts, treeScore, heardTree, rankWeight, branchesFor } from "./model";
import { fillRadius, fillRadiusInward, gapFor, INNER, OUTER, sliceAt, slicePath, slicesApart } from "./geometry";

const obs = (id: string, q: number, ai: string, names: [string, number][], scored = true): Observation =>
  ({
    observation_id: id,
    query_id: `q${q}`,
    query_text: `Question ${q}?`,
    provider_id: ai,
    scored,
    response_text: "",
    model_version: "x",
    mentions: names.map(([entity_id, rank]) => ({ entity_id, entity_kind: entity_id === "self" ? "self" : "competitor", rank, char_start: 0, char_end: 1, is_passing_mention: false })),
  }) as unknown as Observation;

const labelOf = (id: string) => id.toUpperCase();
const SET = [
  obs("a", 0, "gemini", [["self", 1], ["rival", 2]]),
  obs("b", 0, "groq", [["rival", 1]]),
  obs("c", 1, "gemini", [["rival", 1], ["other", 2]]),
  obs("d", 1, "groq", []),
  obs("e", 2, "gemini", [["self", 1]], false),
];

describe("buildTree", () => {
  it("makes one branch per scored question", () => {
    const m = buildTree(SET, { labelOf });
    expect(m.branches.map((s) => s.text)).toEqual(["Question 0?", "Question 1?"]);
    expect(m.ais).toEqual([{ id: "gemini", label: "GEMINI" }, { id: "groq", label: "GROQ" }]);
  });

  it("fills a branch by place and by how often you're named", () => {
    const [first, second] = buildTree(SET, { labelOf }).branches;
    expect(first.fill).toBeCloseTo(0.5); // first place once, out of two answers
    expect(first.named).toBe(1);
    expect(second.fill).toBe(0);
    expect(second.others).toEqual([{ id: "other", count: 1 }, { id: "rival", count: 1 }]);
  });

  it("reads the stored index back off the tree", () => {
    const metrics = { per_question: { x: { text: "question 0", vi: 31.5, answers: 2, named: 1 }, y: { text: "question 1", vi: 0, answers: 2, named: 0 } } } as unknown as MetricsV2;
    expect(treeScore(buildTree(SET, { labelOf, metrics }))).toBeCloseTo(15.75);
  });

  it("can show one AI, or a rival beside you", () => {
    expect(treeScore(buildTree(SET, { labelOf, ai: "groq" }))).toBe(0);
    const [first, second] = buildTree(SET, { labelOf, rival: "rival" }).branches;
    expect(first.rival).toBeCloseTo((rankWeight(2) + rankWeight(1)) / 2);
    expect(second.rival).toBeCloseTo(0.5);
  });

  it("counts answers and finds the branches behind them", () => {
    const m = buildTree(SET, { labelOf });
    expect(treeCounts(m)).toEqual({ answers: 4, named: 1, rivalOnly: 2, nobody: 1, questions: 2, lit: 1 });
    expect([...branchesFor(m, ["c", "nothing"])]).toEqual([1]);
  });
});

describe("a tree with no answers", () => {
  it("has no score, and fills in order while a check runs", () => {
    expect(treeScore(blankTree(5))).toBeNull();
    expect(heardTree(4, 0.375).branches.map((s) => s.heard)).toEqual([1, 0.5, 0, 0]);
    expect(heardTree(4, 2).branches.every((s) => s.heard === 1)).toBe(true);
  });
});

describe("geometry", () => {
  it("fills by area", () => {
    const r = fillRadius(0.3);
    expect((r * r - INNER * INNER) / (OUTER * OUTER - INNER * INNER)).toBeCloseTo(0.3);
    expect(fillRadius(0)).toBe(INNER);
    expect(fillRadius(1)).toBe(OUTER);
    expect(fillRadiusInward(0)).toBe(OUTER);
    expect(fillRadiusInward(1)).toBe(INNER);
  });

  it("finds the branch under a point", () => {
    expect(sliceAt(1, -80, 4)).toBe(0);
    expect(sliceAt(80, 1, 4)).toBe(1);
    expect(sliceAt(-1, 80, 4)).toBe(2);
    expect(sliceAt(-1, -80, 4)).toBe(3);
  });

  it("measures the short way round", () => {
    expect(slicesApart(0.1, Math.PI * 2 - 0.1, 10)).toBeCloseTo((0.2 / (Math.PI * 2)) * 10);
  });

  it("draws closed shapes, and nothing for an empty branch", () => {
    for (const n of [1, 2, 3, 17, 50]) {
      const d = slicePath(n - 1, n, INNER, OUTER, gapFor(n));
      expect(d.endsWith("Z")).toBe(true);
      expect(d).not.toMatch(/NaN|undefined/);
    }
    expect(slicePath(0, 17, INNER, INNER)).toBe("");
  });
});
