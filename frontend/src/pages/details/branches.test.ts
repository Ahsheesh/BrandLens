import { describe, expect, it } from "vitest";
import { blankTree } from "../../tree/model";
import type { TreeModel } from "../../tree/model";
import { questionBranches } from "./branches";

const checked: TreeModel = {
  ...blankTree(3),
  branches: blankTree(3).branches.map((p, i) => ({ ...p, text: ["Best cake?", "Where to eat", "Cheap lunch"][i], named: i === 0 ? 2 : 0, total: 3, fill: i === 0 ? 0.5 : 0 })),
};
const on = (...texts: string[]) => texts.map((text) => ({ text, enabled: true }));

describe("questionBranches", () => {
  it("is a branch where AI names you and an outline where it doesn't", () => {
    const q = questionBranches(checked, on("Best cake?", "Where to eat", "Cheap lunch"));
    expect(q.model).toBe(checked);
    expect([...q.hoped]).toEqual([1, 2]);
    expect(q.shed.size).toBe(0);
    expect(q.lit).toBe(1);
  });

  it("lets go of a question that is switched off, reworded or deleted", () => {
    const q = questionBranches(checked, [{ text: "best cake", enabled: false }, ...on("Where to eat?")]);
    expect([...q.shed]).toEqual([0, 2]);
    expect([...q.hoped]).toEqual([1]);
    expect(q.lit).toBe(0);
  });

  it("sews in a new question", () => {
    const q = questionBranches(checked, on("Best cake?", "Where to eat", "Cheap lunch", "Open late?"));
    expect(q.model.branches).toHaveLength(4);
    expect(q.hoped.has(3)).toBe(true);
  });

  it("is a bud with a branch for each question before the first check", () => {
    const q = questionBranches(null, on("Best cake?", "Where to eat"));
    expect(q.model.branches).toHaveLength(2);
    expect(q.model.branches.every((p) => p.total === 0)).toBe(true);
  });
});
