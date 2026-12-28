import type { AnswerLang, LanguageAnswer, LanguageCheck, LanguageSetup, LanguageSetupInput, TranslatedLang } from "../../api/types";
import { blankTree, buildTree } from "../../tree/model";
import type { TreeModel } from "../../tree/model";

export const TRANSLATED: TranslatedLang[] = ["hi", "mr"];
export const MIN_QUESTIONS = 4; // the server refuses fewer

export const LANGS: AnswerLang[] = ["en", "hi", "mr"];

/** 12.4 → "+12", −3.2 → "−3", with a real minus sign. Rounds outwards for range ends when asked. */
export function signed(x: number, round: (n: number) => number = Math.round): string {
  const n = round(x);
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
}

/**
 * One tree per language, with the same question at the same place in all three, so a branch can be compared by looking
 * across. A question with no answer in a language stays as a gap.
 */
export function languageTree(answers: LanguageAnswer[], check: Pick<LanguageCheck, "questions">, lang: AnswerLang, labelOf: (id: string) => string): TreeModel {
  const own = answers.filter((a) => a.language === lang).map((a) => ({ ...a, query_id: a.concept_id, query_text: a.concept_id }));
  const built = buildTree(own, { labelOf });
  const byId = new Map(built.branches.map((p) => [p.id, p]));
  const blank = blankTree(1).branches[0];
  return {
    ais: built.ais,
    branches: check.questions.map((q) => ({ ...(byId.get(q.concept_id) ?? blank), id: q.concept_id, text: q.texts[lang] })),
  };
}

/** Questions where one language names you and another, also answered, does not. */
export function disagreements(trees: TreeModel[]): number[] {
  const n = trees[0]?.branches.length ?? 0;
  return Array.from({ length: n }, (_, i) => i).filter((i) => {
    const seen = trees.map((f) => f.branches[i]).filter((p) => p.total > 0);
    return seen.some((p) => p.named > 0) && seen.some((p) => p.named === 0);
  });
}

/** The questions as branches while they are being translated: one is there once both translations are approved. */
export function approvedTree(questions: LanguageSetup["questions"], done: (id: string) => boolean): TreeModel {
  const model = blankTree(questions.length);
  return { ...model, branches: model.branches.map((p, i) => ({ ...p, id: questions[i].concept_id, text: questions[i].en, fill: done(questions[i].concept_id) ? 1 : 0, total: 1 })) };
}

/** What the editor holds: names as one comma-separated line per business. */
export interface SetupForm {
  names: Record<string, string>;
  translations: LanguageSetupInput["translations"];
}

export function formFrom(setup: LanguageSetup): SetupForm {
  return {
    names: Object.fromEntries(setup.names.map((n) => [n.entity_id, n.names.join(", ")])),
    translations: setup.questions.map(({ concept_id, hi, mr }) => ({ concept_id, hi, mr })),
  };
}

export function toInput(form: SetupForm): LanguageSetupInput {
  return {
    names: Object.entries(form.names).map(([entity_id, line]) => ({
      entity_id,
      names: line.split(",").map((n) => n.trim()).filter(Boolean),
    })),
    translations: form.translations,
  };
}

/** Editing a text makes it the owner's and takes the approval away: it was given to other words. */
export function editText(form: SetupForm, conceptId: string, lang: TranslatedLang, text: string): SetupForm {
  return patch(form, conceptId, lang, { text, source: "owner", approved: false });
}

export function setApproved(form: SetupForm, conceptId: string, lang: TranslatedLang, approved: boolean): SetupForm {
  return patch(form, conceptId, lang, { approved });
}

function patch(form: SetupForm, conceptId: string, lang: TranslatedLang, change: object): SetupForm {
  return { ...form, translations: form.translations.map((t) => (t.concept_id === conceptId ? { ...t, [lang]: { ...t[lang], ...change } } : t)) };
}

/** Puts AI drafts only where the form is still empty, so nothing the owner typed is replaced. */
export function fillEmpty(form: SetupForm, drafts: LanguageSetupInput): SetupForm {
  const byId = new Map(drafts.translations.map((d) => [d.concept_id, d]));
  const names = { ...form.names };
  for (const d of drafts.names) if (!names[d.entity_id]?.trim()) names[d.entity_id] = d.names.join(", ");
  return {
    names,
    translations: form.translations.map((t) => {
      const d = byId.get(t.concept_id);
      return d ? { ...t, hi: t.hi.text.trim() ? t.hi : d.hi, mr: t.mr.text.trim() ? t.mr : d.mr } : t;
    }),
  };
}

/** One answer to one question in each language: one that names you when there is one, else the first. */
export function answersOf(answers: LanguageAnswer[], conceptId: string): Partial<Record<LanguageAnswer["language"], LanguageAnswer>> {
  const out: Partial<Record<LanguageAnswer["language"], LanguageAnswer>> = {};
  const named = (a: LanguageAnswer) => a.mentions.some((m) => m.entity_kind === "self");
  for (const a of answers) {
    if (a.concept_id !== conceptId) continue;
    const kept = out[a.language];
    if (!kept || (!named(kept) && named(a))) out[a.language] = a;
  }
  return out;
}
