// The same questions in three languages, as three trees with the same branches in the same places. Pick a language and the
// big tree turns into it, so you see which branches go; the list underneath names the questions where they disagree.
import { useId, useMemo, useState } from "react";
import type { AnswerLang, LanguageAnswer, LanguageCheck, LanguageContrast } from "../../api/types";
import { asQuestion } from "../../brand/describe";
import { Portrait } from "../../tree/Portrait";
import type { TreeModel } from "../../tree/model";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { KIND_KEY } from "../dashboard/answerHighlight";
import { replayPieces } from "../sources/sourceModel";
import { ReadMore } from "../ui/ReadMore";
import { answersOf, disagreements, LANGS, signed } from "./languageModel";

const SHORT = 6;

const VERDICT: Record<LanguageContrast["verdict"], MessageKey> = {
  lower: "languages.compare.lower",
  higher: "languages.compare.higher",
  no_clear_difference: "languages.compare.no_clear_difference",
  not_named: "languages.compare.not_named",
  insufficient_data: "languages.compare.insufficient_data",
  not_validated: "languages.compare.not_validated",
};

/** Three trees to pick from. */
export function Tongues({ trees, check, value, onPick }: { trees: TreeModel[]; check: LanguageCheck; value: AnswerLang; onPick: (lang: AnswerLang) => void }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <div className="tongues" role="group" aria-label={t("languages.wall.pick")}>
      {LANGS.map((lang, i) => {
        const self = check.languages[lang].entities.self;
        return (
          <button key={lang} type="button" aria-pressed={value === lang} onClick={() => onPick(lang)}>
            <i className="tongue-tree">
              <Portrait model={trees[i]} spread={0.9} />
            </i>
            <b lang={lang}>{t(`languages.own.${lang}`)}</b>
            <span>{t("languages.wall.of", { named: fmt.number(self?.named ?? 0), total: fmt.number(self?.answers ?? 0) })}</span>
            {lang !== "en" && <span className="sr-only">({t(`languages.name.${lang}`)})</span>}
          </button>
        );
      })}
    </div>
  );
}

/** How each language compares with English: the sentence, then the difference with its likely range. */
export function Contrasts({ contrasts }: { contrasts: LanguageContrast[] }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <ul className="lines">
      {contrasts.map((c) => {
        const language = t(`languages.name.${c.language}`);
        return (
          <li key={c.language}>
            <p className="lang-verdict">
              {language}: {t(VERDICT[c.verdict], { language })}
            </p>
            {c.delta !== null && c.ci && c.visibility !== null && c.visibility_base !== null && c.verdict !== "not_named" && (
              <p>
                {t("languages.diff.score", {
                  score: fmt.number(Math.round(c.visibility)),
                  base: fmt.number(Math.round(c.visibility_base)),
                  low: signed(c.ci[0], Math.floor),
                  high: signed(c.ci[1], Math.ceil),
                })}
                {c.mde !== null && <> {t("languages.diff.mde", { mde: fmt.number(Math.ceil(c.mde)) })}</>}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Question by question, the ones they disagree on first. */
export function Disagreements({ check, trees, answers, open, onOpen }: { check: LanguageCheck; trees: TreeModel[]; answers: LanguageAnswer[]; open: number | null; onOpen: (i: number | null) => void }) {
  const t = useT();
  const fmt = useFormat();
  const [all, setAll] = useState(false);
  const differ = useMemo(() => disagreements(trees), [trees]);
  // Disagreements first, so the short list is the top of the long one.
  const ordered = check.questions.map((_, i) => i).sort((a, b) => Number(differ.includes(b)) - Number(differ.includes(a)) || a - b);
  const short = Math.min(SHORT, differ.length || SHORT);
  const rows = all ? ordered : [...ordered.slice(0, short), ...(open !== null && !ordered.slice(0, short).includes(open) ? [open] : [])];

  return (
    <section className="panel" aria-labelledby="lang-split-title">
      <h2 id="lang-split-title">{differ.length ? t.n("languages.split.title", differ.length, { n: fmt.number(differ.length) }) : t("languages.split.none")}</h2>
      <div className="lang-list">
        <div className="lang-cols" aria-hidden="true">
          <span />
          {LANGS.map((l) => (
            <span key={l} lang={l}>
              {t(`languages.own.${l}`)}
            </span>
          ))}
        </div>
        <ul className="lines">
          {rows.map((i) => (
            <Row key={check.questions[i].concept_id} check={check} index={i} trees={trees} answers={answers} open={open === i} onToggle={() => onOpen(open === i ? null : i)} />
          ))}
        </ul>
      </div>
      {check.questions.length > short && (
        <p>
          <button type="button" className="btn btn-small" aria-expanded={all} onClick={() => setAll((a) => !a)}>
            {all ? t("languages.split.fewer") : t("languages.split.all", { n: fmt.number(check.questions.length) })}
          </button>
        </p>
      )}
    </section>
  );
}

function Row({ check, index, trees, answers, open, onToggle }: { check: LanguageCheck; index: number; trees: TreeModel[]; answers: LanguageAnswer[]; open: boolean; onToggle: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const id = useId();
  const q = check.questions[index];
  const shown = open ? answersOf(answers, q.concept_id) : {};
  return (
    <li>
      <button type="button" className="lang-row" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="lang-q">
          <span className="disclosure-mark" data-open={open} aria-hidden="true" />
          <span lang="en">{asQuestion(q.texts.en)}</span>
        </span>
        {LANGS.map((l, li) => {
          const p = trees[li].branches[index];
          return (
            <span key={l} className="lang-mark num">
              <span className={`key key-${p.named > 0 ? "you" : "nobody"}`} aria-hidden="true" />
              <span className="sr-only">{t(`languages.name.${l}`)}: </span>
              <span>{p.total ? t("languages.split.count", { named: fmt.number(p.named), total: fmt.number(p.total) }) : "–"}</span>
            </span>
          );
        })}
      </button>
      <div id={id} className="lang-said" hidden={!open}>
        {open &&
          LANGS.map((lang) => (
            <article key={lang}>
              <h3 lang={lang}>{q.texts[lang]}</h3>
              {shown[lang] ? <Said answer={shown[lang]} /> : <p className="small">{t("languages.answers.missing")}</p>}
            </article>
          ))}
      </div>
    </li>
  );
}

function Said({ answer }: { answer: LanguageAnswer }) {
  const t = useT();
  return (
    <ReadMore lines={9} className="ai-words lang-words">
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
