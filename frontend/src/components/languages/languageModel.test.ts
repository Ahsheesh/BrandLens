import { describe, expect, it } from "vitest";
import type { LanguageAnswer, LanguageSetup } from "../../api/types";
import { answersOf, disagreements, editText, fillEmpty, formFrom, languageTree, setApproved, signed, toInput } from "./languageModel";

const tr = (text: string, approved = false) => ({ text, source: "ai_draft" as const, approved });
const setup: LanguageSetup = {
  questions: [
    { concept_id: "a", intent_type: "local", en: "A", hi: tr("क", true), mr: tr("ख"), problem: null },
    { concept_id: "b", intent_type: "local", en: "B", hi: tr(""), mr: tr("ग"), problem: "missing" },
  ],
  names: [
    { entity_id: "self", label: "X", names: ["गजानन", "गजानन वडा पाव"] },
    { entity_id: "r", label: "R", names: [] },
  ],
  ready_count: 1,
  unapproved_count: 1,
  updated_at: null,
};

describe("languageModel", () => {
  it("writes signs and rounds ranges outwards", () => {
    expect([signed(12.4), signed(-3.2), signed(0.2), signed(-0.2)]).toEqual(["+12", "−3", "0", "0"]);
    expect([signed(-3.2, Math.floor), signed(3.2, Math.ceil)]).toEqual(["−4", "+4"]);
  });

  it("round-trips the names and drops empty ones", () => {
    const form = formFrom(setup);
    expect(form.names.self).toBe("गजानन, गजानन वडा पाव");
    expect(toInput({ ...form, names: { self: " गजानन ,, " } }).names).toEqual([{ entity_id: "self", names: ["गजानन"] }]);
  });

  it("takes the approval away when the words change", () => {
    const form = editText(formFrom(setup), "a", "hi", "नया");
    expect(form.translations[0].hi).toEqual({ text: "नया", source: "owner", approved: false });
    expect(form.translations[0].mr.text).toBe("ख");
    expect(setApproved(form, "a", "hi", true).translations[0].hi.approved).toBe(true);
  });

  it("fills only what is empty", () => {
    const drafts = { names: [{ entity_id: "self", names: ["दूसरा"] }, { entity_id: "r", names: ["आर"] }], translations: [{ concept_id: "b", hi: tr("घ"), mr: tr("दूसरा") }] };
    const form = fillEmpty(formFrom(setup), drafts);
    expect([form.names.self, form.names.r]).toEqual(["गजानन, गजानन वडा पाव", "आर"]);
    expect([form.translations[1].hi.text, form.translations[1].mr.text]).toEqual(["घ", "ग"]);
  });

  const answer = (concept_id: string, language: string, response_text: string, named = false) =>
    ({
      concept_id,
      language,
      response_text,
      observation_id: response_text,
      query_id: response_text,
      query_text: response_text,
      provider_id: "p",
      mentions: named ? [{ entity_id: "self", entity_kind: "self", rank: 1 }] : [],
    }) as unknown as LanguageAnswer;

  it("picks one answer per language, preferring one that names you", () => {
    const found = answersOf([answer("a", "en", "1"), answer("a", "en", "2", true), answer("b", "hi", "3")], "a");
    expect([found.en?.response_text, found.hi]).toEqual(["2", undefined]);
  });

  it("keeps every question in the same place in each ring and finds where they differ", () => {
    const texts = { en: "e", hi: "h", mr: "m" };
    const check = { questions: ["a", "b"].map((concept_id) => ({ concept_id, texts, unapproved: [] })) };
    const answers = [answer("b", "en", "1", true), answer("a", "en", "2"), answer("b", "hi", "3")];
    const en = languageTree(answers, check, "en", (id) => id);
    const hi = languageTree(answers, check, "hi", (id) => id);
    expect(en.branches.map((s) => [s.id, s.named, s.total])).toEqual([["a", 0, 1], ["b", 1, 1]]);
    expect(hi.branches.map((s) => [s.id, s.total])).toEqual([["a", 0], ["b", 1]]);
    expect(disagreements([en, hi])).toEqual([1]);
  });
});
