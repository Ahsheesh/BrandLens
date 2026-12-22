import { describe, expect, it } from "vitest";
import type { BrandFacts, FactCheck } from "../../api/types";
import { getT } from "../../i18n";
import { confirmedValue, factName, formFromFacts, sortChecks, toFactsInput } from "./factsModel";

const FACTS: BrandFacts = {
  brand_key: "b", address: "Naupada", areas: ["Thane"], hours: { open: "07:00", close: "22:00" }, closed_days: ["sunday"],
  prices: [{ item: "vada pav", min: 20, max: 25 }], services: [{ name: "home delivery", offered: false }],
  ask_in_checks: true, updated_at: null, fact_questions: [],
};
const t = getT("en");
const fmt = { number: (n: number) => String(n) };

const check = (fact: string, wrong: number, right: number, unclear = 0): FactCheck => ({
  fact, wrong, right, unclear, stated: wrong + right, wrong_share: wrong + right ? wrong / (wrong + right) : null,
  ci: null, readings: 1, answers: 9, evidence_refs: [], examples: [],
});

describe("facts form", () => {
  it("round-trips saved facts", () => {
    const { brand_key: _b, updated_at: _u, fact_questions: _q, ...input } = FACTS;
    expect(toFactsInput(formFromFacts(FACTS))).toEqual({ body: input });
  });
  it("keeps 'not confirmed' apart from 'open every day'", () => {
    const form = formFromFacts(FACTS);
    expect(toFactsInput({ ...form, daysMode: "unset" })).toMatchObject({ body: { closed_days: null } });
    expect(toFactsInput({ ...form, daysMode: "every" })).toMatchObject({ body: { closed_days: [] } });
  });
  it("drops blank rows and stops on half-filled ones", () => {
    const form = formFromFacts(FACTS);
    expect(toFactsInput({ ...form, prices: [{ item: " ", min: "", max: "" }] })).toMatchObject({ body: { prices: [] } });
    expect(toFactsInput({ ...form, prices: [{ item: "tea", min: "", max: "" }] })).toHaveProperty("error");
    expect(toFactsInput({ ...form, prices: [{ item: "tea", min: "20", max: "10" }] })).toHaveProperty("error");
    expect(toFactsInput({ ...form, close: "" })).toHaveProperty("error");
  });
});

describe("Truth Check display", () => {
  it("names facts and confirmed values", () => {
    expect(factName("price:vada pav", t)).toContain("vada pav");
    expect(confirmedValue("price:vada pav", FACTS, t, fmt)).toBe("₹20–₹25");
    expect(confirmedValue("hours", FACTS, t, fmt)).toBe("07:00–22:00");
    expect(confirmedValue("closed_days", FACTS, t, fmt)).toBe("Sunday");
  });
  it("puts wrong facts first and silent ones last", () => {
    const order = sortChecks([check("a", 0, 0), check("b", 0, 3), check("c", 1, 3), check("d", 3, 0)]).map((c) => c.fact);
    expect(order).toEqual(["d", "c", "b", "a"]);
  });
});
