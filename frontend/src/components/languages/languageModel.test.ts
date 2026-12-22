import { describe, expect, it } from "vitest";
import type { LanguageAnswer, LanguageSetup } from "../../api/types";
import { answersOf, editText, fillEmpty, formFrom, onTrack, setApproved, signed, toInput } from "./languageModel";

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
    expect([onTrack(-100), onTrack(0), onTrack(250)]).toEqual([0, 50, 100]);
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

  it("picks one answer per language", () => {
    const a = (concept_id: string, language: string, response_text: string) => ({ concept_id, language, response_text }) as LanguageAnswer;
    const found = answersOf([a("a", "en", "1"), a("a", "en", "2"), a("b", "hi", "3")], "a");
    expect([found.en?.response_text, found.hi]).toEqual(["1", undefined]);
  });
});
