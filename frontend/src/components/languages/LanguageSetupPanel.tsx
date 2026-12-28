import { ArrowLeft, Check } from "lucide-react";
import { useMemo, useState } from "react";
import { draftLanguages, saveLanguages } from "../../api/client";
import type { LanguageSetup } from "../../api/types";
import { BrandStage } from "../../brand/BrandStage";
import { asQuestion } from "../../brand/describe";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { ModuleShell } from "../module/ModuleShell";
import { approvedTree, editText, fillEmpty, formFrom, setApproved, TRANSLATED, toInput } from "./languageModel";

/**
 * The translated questions, one at a time: the names first, then each question in English with its Hindi and Marathi under
 * it. Nothing counts as approved until the owner says so for that question, and then its branch opens.
 */
export function LanguageSetupPanel({
  brandKey,
  setup,
  canDraft,
  onSaved,
  onClose,
}: {
  brandKey: string;
  setup: LanguageSetup;
  canDraft: boolean;
  onSaved(setup: LanguageSetup): void;
  onClose(): void;
}) {
  const t = useT();
  const fmt = useFormat();
  const [form, setForm] = useState(() => formFrom(setup));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "draft" | null>(null);
  const [error, setError] = useState<{ text: string; tech: string } | null>(null);
  // Step 0 is the names; step n is question n. Start at the first thing still to do.
  const [step, setStep] = useState(() => {
    if (!setup.names.some((n) => n.entity_id === "self" && n.names.length)) return 0;
    const todo = setup.questions.findIndex((q) => TRANSLATED.some((l) => !q[l].approved));
    return todo < 0 ? 0 : todo + 1;
  });
  const total = setup.questions.length;
  const question = step > 0 ? setup.questions[step - 1] : null;
  const row = question && form.translations.find((r) => r.concept_id === question.concept_id);
  const approved = (id: string) => {
    const r = form.translations.find((x) => x.concept_id === id);
    return !!r && TRANSLATED.every((l) => r[l].approved);
  };
  const done = setup.questions.filter((q) => approved(q.concept_id)).length;
  const missing = form.translations.some((r) => TRANSLATED.some((l) => !r[l].text.trim())) || setup.names.some((n) => !form.names[n.entity_id]?.trim());

  const change = (next: typeof form) => {
    setForm(next);
    setDirty(true);
  };

  /** Saves what changed, then moves on. A failed save stays where it is. */
  function save(next: typeof form, changed: boolean, then: () => void) {
    if (!changed) return then();
    setBusy("save");
    setError(null);
    saveLanguages(brandKey, toInput(next))
      .then((saved) => {
        setForm(formFrom(saved));
        setDirty(false);
        onSaved(saved);
        then();
      })
      .catch((err: unknown) => setError({ text: t("languages.setup.saveFailed"), tech: err instanceof Error ? err.message : String(err) }))
      .finally(() => setBusy(null));
  }

  const go = (to: number) => save(form, dirty, () => setStep(to));

  function approve() {
    let next = form;
    for (const l of TRANSLATED) if (row?.[l].text.trim()) next = setApproved(next, question!.concept_id, l, true);
    setForm(next);
    save(next, true, () => (step < total ? setStep(step + 1) : onClose()));
  }

  function draft() {
    setBusy("draft");
    setError(null);
    draftLanguages(brandKey)
      .then((drafts) => change(fillEmpty(form, drafts)))
      .catch((err: unknown) => setError({ text: t("languages.setup.fillFailed"), tech: err instanceof Error ? err.message : String(err) }))
      .finally(() => setBusy(null));
  }

  const complete = row && TRANSLATED.every((l) => row[l].text.trim());
  const tree = useMemo(
    () => approvedTree(setup.questions, (id) => !!form.translations.find((r) => r.concept_id === id && TRANSLATED.every((l) => r[l].approved))),
    [setup.questions, form.translations],
  );

  const progress = t("languages.setup.progress", { done: fmt.number(done), total: fmt.number(total) });

  return (
    <ModuleShell
      section="analysis"
      title={question ? t("languages.setup.step", { n: fmt.number(step), total: fmt.number(total) }) : t("languages.setup.namesTitle")}
      blurb={question ? undefined : t("languages.setup.namesHint")}
      wall={
        <BrandStage model={tree} current={step > 0 ? step - 1 : null} onOpen={(i) => go(i + 1)}>
          <p className="label-score">
            <b>{fmt.number(done)}</b>
            <span>
              <span>{t("languages.wall.approved", { total: fmt.number(total) })}</span>
            </span>
          </p>
        </BrandStage>
      }
      actions={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => save(form, dirty, onClose)}>
            <ArrowLeft size={18} aria-hidden="true" />
            {t("languages.setup.done")}
          </button>
          <label className="chooser">
            <span className="sr-only">{t("languages.setup.jump")}</span>
            <select value={step} onChange={(e) => go(Number(e.target.value))}>
              <option value={0}>{t("languages.setup.names")}</option>
              {setup.questions.map((q, i) => (
                <option key={q.concept_id} value={i + 1}>
                  {`${approved(q.concept_id) ? "✓ " : ""}${i + 1}. ${q.en}`}
                </option>
              ))}
            </select>
          </label>
          <span className="sr-only" role="status">
            {progress}
          </span>
        </>
      }
    >
      {canDraft && missing && (
        <div className="card switch-row">
          <p>{t("languages.setup.fillNote")}</p>
          <button type="button" className="btn btn-primary btn-small" disabled={busy !== null} onClick={draft}>
            {t(busy === "draft" ? "languages.setup.filling" : "languages.setup.fill")}
          </button>
        </div>
      )}

      <form
        className="form"
        key={step}
        onSubmit={(e) => {
          e.preventDefault();
          if (step === 0) go(Math.min(1, total));
          else if (complete) approve();
        }}
      >
        {question && row ? (
          <>
            <p className="talk-line" lang="en">
              {asQuestion(question.en)}
            </p>
            {question.problem === "names_brand" && <p className="field-error">{t("languages.setup.namesBrand")}</p>}
            {TRANSLATED.map((lang) => {
              const value = row[lang];
              return (
                <div key={lang} className="field">
                  <label htmlFor={`lang-${lang}`}>{t(`languages.name.${lang}`)}</label>
                  <textarea id={`lang-${lang}`} className="lang-input" lang={lang} rows={2} maxLength={200} value={value.text} onChange={(e) => change(editText(form, question.concept_id, lang, e.target.value))} />
                  <span className="lang-state">
                    {value.approved ? (
                      <>
                        <Check size={16} aria-hidden="true" />
                        {t("languages.setup.approved")}
                        <button type="button" className="link-quiet" onClick={() => change(setApproved(form, question.concept_id, lang, false))}>
                          {t("languages.setup.unapprove")}
                        </button>
                      </>
                    ) : !value.text.trim() ? (
                      t("languages.setup.missing")
                    ) : (
                      t(value.source === "ai_draft" ? "languages.setup.draft" : "languages.setup.yours")
                    )}
                  </span>
                </div>
              );
            })}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-big" disabled={busy !== null || !complete}>
                {t(busy === "save" ? "languages.setup.saving" : step < total ? "languages.setup.right" : "languages.setup.rightLast")}
              </button>
              <button type="button" className="btn btn-secondary btn-big" disabled={busy !== null} onClick={() => go(step - 1)}>
                {t("languages.setup.back")}
              </button>
              {step < total && (
                <button type="button" className="btn btn-ghost btn-big" disabled={busy !== null} onClick={() => go(step + 1)}>
                  {t("languages.setup.skip")}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            {setup.names.map((n) => (
              <label key={n.entity_id} className="field">
                <span className="field-label">{n.label}</span>
                <input
                  lang="mr"
                  value={form.names[n.entity_id] ?? ""}
                  placeholder={t("languages.setup.namesPlaceholder")}
                  onChange={(e) => change({ ...form, names: { ...form.names, [n.entity_id]: e.target.value } })}
                />
              </label>
            ))}
            <div className="form-actions">
              <button type="submit" className="btn btn-primary btn-big" disabled={busy !== null}>
                {t(busy === "save" ? "languages.setup.saving" : "languages.setup.next")}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="alert alert-error" role="alert">
            {error.text}
            <Details>
              {" "}
              <span className="small" lang="en">
                {error.tech}
              </span>
            </Details>
          </p>
        )}
      </form>
    </ModuleShell>
  );
}
