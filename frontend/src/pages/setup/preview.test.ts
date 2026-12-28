import { describe, expect, it } from "vitest";
import { ARCS, fieldOfError, PLACES, previewQuestions, suggestions } from "./preview";
import { EMPTY } from "./validate";

const values = { ...EMPTY, name: "Test Vada Pav", category: "vada pav", cities: "Dadar" };
const asked = (v: typeof EMPTY) => previewQuestions(v).filter(Boolean);

describe("previewQuestions", () => {
  it("has nothing to ask until it knows what is sold", () => {
    expect(asked({ ...EMPTY, cities: "Dadar" })).toEqual([]);
  });

  it("uses the server's templates and stand-ins", () => {
    expect(asked(values)).toEqual([
      "best vada pav for everyday customers",
      "how do I find a good vada pav",
      "most affordable vada pav",
      "fastest vada pav",
      "easiest vada pav",
      "vada pav in Dadar",
      "who should I hire to help me choose a vada pav",
    ]);
  });

  it("caps each kind at the server's slot count and keeps each arc in its place", () => {
    const full = previewQuestions({ ...values, cities: "a,b,c,d,e", competitors: "A,B,C,D", audiences: "1,2,3,4,5", jobs: "w,x,y,z,v" });
    expect(full).toHaveLength(PLACES);
    expect(full.every(Boolean)).toBe(true);
    expect(full[ARCS.competitors.from]).toBe("alternatives to A");
    expect(full[ARCS.cities.from + 2]).toBe("vada pav in c");
  });
});

describe("suggestions", () => {
  it("offers what the name says first, and drops what is already chosen", () => {
    expect(suggestions("category", { ...EMPTY, name: "Test Opticians" })[0]).toBe("optician");
    expect(suggestions("audiences", { ...values, audiences: "Students" })).not.toContain("students");
  });

  it("only shortens the owner's own name for other names", () => {
    expect(suggestions("aliases", values)).toEqual(["Test"]);
  });
});

describe("fieldOfError", () => {
  it("finds the step a refusal belongs to", () => {
    expect(fieldOfError("'competitors' can have at most 10 entries (got 11)")).toBe("competitors");
    expect(fieldOfError("jobs_to_be_done: List should have at most 10 items")).toBe("jobs");
    expect(fieldOfError("A business named 'X' already exists")).toBe("name");
    expect(fieldOfError("500 Internal Server Error")).toBeNull();
  });
});
