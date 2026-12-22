import { useState } from "react";
import { getLanguageAnswers } from "../../api/client";
import type { AnswerLang, LanguageAnswer, LanguageCheck } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { useT } from "../../i18n";
import { KIND_KEY } from "../dashboard/answerHighlight";
import { replayPieces } from "../sources/sourceModel";
import { ReadMore } from "../ui/ReadMore";
import { answersOf } from "./languageModel";

const LANGS: AnswerLang[] = ["en", "hi", "mr"];
const LINES = 12;

/** One question and its answer in each language, next to each other. */
export function LanguageAnswers({ brandKey, check }: { brandKey: string; check: LanguageCheck }) {
  const t = useT();
  const [concept, setConcept] = useState(check.questions[0].concept_id);
  const answers = useAsync(() => getLanguageAnswers(brandKey, check.check_id), [brandKey, check.check_id]);
  const question = check.questions.find((q) => q.concept_id === concept) ?? check.questions[0];
  const shown = answers.status === "ready" ? answersOf(answers.data, question.concept_id) : {};

  return (
    <section aria-labelledby="lang-answers-title">
      <div className="module-section-head">
        <h2 id="lang-answers-title">{t("languages.answers.title")}</h2>
      </div>
      <label className="field lang-question">
        {t("languages.answers.question")}
        <select value={question.concept_id} onChange={(e) => setConcept(e.target.value)}>
          {check.questions.map((q) => (
            <option key={q.concept_id} value={q.concept_id}>
              {q.texts.en}
            </option>
          ))}
        </select>
      </label>
      {answers.status === "loading" && <p className="status">{t("languages.loading")}</p>}
      {answers.status === "error" && (
        <div className="alert alert-error" role="alert">
          {t("languages.answers.loadError")}
        </div>
      )}
      {answers.status === "ready" && (
        <div className="lang-answers">
          {LANGS.map((lang) => (
            <article key={`${question.concept_id}-${lang}`} className="card replay">
              <p className="eyebrow">{t(`languages.name.${lang}`)}</p>
              <p className="sample-label">{t("languages.answers.asked")}</p>
              <h3 className="sample-question" lang={lang}>
                {question.texts[lang]}
              </h3>
              {shown[lang] ? <Answer answer={shown[lang]} /> : <p className="muted small">{t("languages.answers.missing")}</p>}
            </article>
          ))}
        </div>
      )}
      <p className="sample-legend small">
        <span className="muted">{t("dashboard.sample.legend")}</span>
        {(["self", "competitor"] as const).map((k) => (
          <mark key={k} className={`hl hl-${k}`}>
            {t(KIND_KEY[k])}
          </mark>
        ))}
      </p>
    </section>
  );
}

function Answer({ answer }: { answer: LanguageAnswer }) {
  const t = useT();
  return (
    <ReadMore lines={LINES} className="sample-answer">
      {replayPieces({ ...answer, citations: [], wrong_facts: [] }).map((piece, i) =>
        piece.type === "cite" ? null : piece.mention ? (
          <mark key={i} className={`hl hl-${piece.mention}`} title={t(KIND_KEY[piece.mention])}>
            {piece.text}
          </mark>
        ) : (
          <span key={i}>{piece.text}</span>
        ),
      )}
    </ReadMore>
  );
}
