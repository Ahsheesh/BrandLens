import { describe, expect, it } from "vitest";
import { EMPTY, toSpec, validateField } from "./validate";

const v = (over: Partial<typeof EMPTY>) => ({ ...EMPTY, ...over });

describe("setup details", () => {
  it("needs a name, a category and a city, and nothing else", () => {
    expect(validateField("name", EMPTY)?.key).toBe("pages.add.err.required");
    expect(validateField("cities", EMPTY)?.key).toBe("pages.add.err.required");
    expect(validateField("competitors", EMPTY)).toBeUndefined();
  });

  it("refuses the business itself or a repeat as a rival", () => {
    expect(validateField("competitors", v({ name: "Kettle", competitors: "kettle" }))?.key).toBe("pages.add.err.self");
    expect(validateField("competitors", v({ competitors: "Gear, gear" }))?.key).toBe("pages.add.err.duplicate");
  });

  it("refuses a name with no letters", () => {
    expect(validateField("name", v({ name: "!!!" }))?.key).toBe("pages.add.err.latin");
  });

  it("splits lists and tidies spaces", () => {
    expect(toSpec(v({ name: "  Kettle   and Spoke ", cities: "Lisbon, Porto" }))).toMatchObject({ name: "Kettle and Spoke", cities: ["Lisbon", "Porto"] });
  });
});
