import type { LanguageAnswer, LanguageSetup, LanguageSetupInput, TranslatedLang } from "../../api/types";

export const TRANSLATED: TranslatedLang[] = ["hi", "mr"];
export const MIN_QUESTIONS = 4; // the server refuses fewer

/** 12.4 → "+12", −3.2 → "−3", with a real minus sign. Rounds outwards for range ends when asked. */
export function signed(x: number, round: (n: number) => number = Math.round): string {
  const n = round(x);
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
}

/** Where a difference of −100..100 points sits on a track, in percent. */
export const onTrack = (points: number) => 50 + Math.max(-100, Math.min(100, points)) / 2;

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

/** The first answer to one question in each language. */
export function answersOf(answers: LanguageAnswer[], conceptId: string): Partial<Record<LanguageAnswer["language"], LanguageAnswer>> {
  const out: Partial<Record<LanguageAnswer["language"], LanguageAnswer>> = {};
  for (const a of answers) if (a.concept_id === conceptId) out[a.language] ??= a;
  return out;
}
