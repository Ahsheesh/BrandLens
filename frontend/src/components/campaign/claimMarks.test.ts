import { describe, expect, it } from "vitest";
import { markClaims } from "./claimMarks";

const flagged = (text: string, phrases: string[]) => markClaims(text, phrases).filter((p) => p.flagged).map((p) => p.text);

describe("markClaims", () => {
  it("keeps the text whole and marks every occurrence, whatever the case", () => {
    const text = "The Best bread. Simply the best.";
    expect(markClaims(text, ["best"]).map((p) => p.text).join("")).toBe(text);
    expect(flagged(text, ["best"])).toEqual(["Best", "best"]);
  });

  it("doesn't mark the same letters twice when phrases overlap", () => {
    const text = "number one bakery";
    expect(markClaims(text, ["number one", "one bakery"]).map((p) => p.text).join("")).toBe(text);
    expect(flagged(text, ["number one", "one bakery"])).toEqual(["number one", " bakery"]);
  });

  it("marks nothing for an empty or absent phrase", () => {
    expect(flagged("plain words", ["", "  ", "missing"])).toEqual([]);
  });
});
