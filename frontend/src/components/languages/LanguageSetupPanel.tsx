import { useState } from "react";
import { draftLanguages, saveLanguages } from "../../api/client";
import type { LanguageSetup } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { CollapsibleSection } from "../CollapsibleSection";
import { toast } from "../Toaster";
import { TRANSLATED, editText, fillEmpty, formFrom, setApproved, toInput } from "./languageModel";

/** The Hindi and Marathi version of each question, and the names to look for, to read and approve. */
export function LanguageSetupPanel({ brandKey, setup, canDraft, onSaved }: { brandKey: string; setup: LanguageSetup; canDraft: boolean; onSaved(setup: LanguageSetup): void }) {
  const t = useT();
  const fmt = useFormat();
  const [form, setForm] = useState(() => formFrom(setup));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "draft" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const change = (next: typeof form) => {
    setForm(next);
    setDirty(true);
  };
  const rowOf = new Map(form.translations.map((r) => [r.concept_id, r]));
  const missing =
    form.translations.some((r) => TRANSLATED.some((l) => !r[l].text.trim())) || setup.names.some((n) => !form.names[n.entity_id]?.trim());

  function save() {
    setBusy("save");
    setError(null);
    saveLanguages(brandKey, toInput(form))
      .then((saved) => {
        setForm(formFrom(saved));
        setDirty(false);
        onSaved(saved);
        toast(t("languages.setup.saved"));
      })
      .catch((err: unknown) => setError(`${t("languages.setup.saveFailed")} ${err instanceof Error ? err.message : ""}`))
      .finally(() => setBusy(null));
  }

  function draft() {
    setBusy("draft");
    setError(null);
    draftLanguages(brandKey)
      .then((drafts) => {
        change(fillEmpty(form, drafts));
        toast(t("languages.setup.filled"));
      })
      .catch(() => setError(t("languages.setup.fillFailed")))
      .finally(() => setBusy(null));
  }

  return (
    <CollapsibleSection
      id="languages-setup"
      title={t("languages.setup.title")}
      summary={t("languages.setup.summary", { ready: fmt.number(setup.ready_count), total: fmt.number(setup.questions.length), unapproved: fmt.number(setup.unapproved_count) })}
    >
      <p>{t("languages.setup.intro")}</p>
      {canDraft && missing && (
        <p>
          <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null} onClick={draft}>
            {t(busy === "draft" ? "languages.setup.filling" : "languages.setup.fill")}
          </button>
        </p>
      )}

      <fieldset className="lang-names">
        <legend>{t("languages.setup.names")}</legend>
        <p className="field-hint">{t("languages.setup.namesHint")}</p>
        <div className="form-grid">
          {setup.names.map((n) => (
            <label key={n.entity_id} className="field">
              {n.label}
              <input
                lang="mr"
                value={form.names[n.entity_id] ?? ""}
                placeholder={t("languages.setup.namesPlaceholder")}
                onChange={(e) => change({ ...form, names: { ...form.names, [n.entity_id]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <ol className="lang-rows">
        {setup.questions.map((q) => (
          <li key={q.concept_id} className="lang-row">
            <div>
              <p className="eyebrow">{t("languages.setup.english")}</p>
              <p className="lang-en" lang="en">
                {q.en}
              </p>
              {q.problem && <p className="field-error">{t(q.problem === "missing" ? "languages.setup.missing" : "languages.setup.namesBrand")}</p>}
            </div>
            {TRANSLATED.map((lang) => {
              const value = rowOf.get(q.concept_id)?.[lang] ?? q[lang];
              const language = t(`languages.name.${lang}`);
              return (
                <div key={lang} className="field">
                  <label htmlFor={`${q.concept_id}-${lang}`}>{language}</label>
                  <textarea id={`${q.concept_id}-${lang}`} lang={lang} rows={2} maxLength={200} value={value.text} onChange={(e) => change(editText(form, q.concept_id, lang, e.target.value))} />
                  <span className="lang-approve">
                    <label className="facts-check">
                      <input
                        type="checkbox"
                        checked={value.approved}
                        disabled={!value.text.trim()}
                        aria-label={t("languages.setup.approveAria", { language, question: q.en })}
                        onChange={(e) => change(setApproved(form, q.concept_id, lang, e.target.checked))}
                      />
                      {t("languages.setup.approved")}
                    </label>
                    {value.source === "ai_draft" && !value.approved && value.text && <span className="badge badge-warn">{t("languages.setup.draft")}</span>}
                  </span>
                </div>
              );
            })}
          </li>
        ))}
      </ol>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <p className="lang-save">
        <button type="button" className="btn btn-primary" disabled={!dirty || busy !== null} onClick={save}>
          {t(busy === "save" ? "languages.setup.saving" : "languages.setup.save")}
        </button>
        {dirty && <span className="muted small">{t("languages.setup.unsaved")}</span>}
      </p>
    </CollapsibleSection>
  );
}
