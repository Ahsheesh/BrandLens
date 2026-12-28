// One question's page, laid out as the chat it was: what your customer asked, what it comes to in a line, one button per
// answer, the order the names came in, and then the AI's own words.
import { motion } from "motion/react";
import { useRef } from "react";
import type { TouchEvent } from "react";
import { asQuestion } from "../../brand/describe";
import { AnswerText } from "../../components/evidence/AnswerText";
import { mentionLabel, rankedEntities } from "../../components/evidence/mentions";
import { useIntentLabel } from "../../format";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { useReducedMotion } from "../../settings/motion";
import { kindOf } from "../../tree/model";
import type { Observation } from "../../api/types";
import { matches, verdictOf } from "./model";
import type { Filters, Question } from "./model";

const SWIPE = 64;

export function Reader({
  question,
  number,
  total,
  answer,
  filters,
  names,
  labelOf,
  runId,
  from,
  onAnswer,
  onSwipe,
}: {
  question: Question;
  /** Its place round the tree, or 0 for a question that has no branch. */
  number: number;
  total: number;
  answer: Observation;
  filters: Filters;
  names: Record<string, string>;
  labelOf: (id: string) => string;
  runId: string;
  /** Which side the page comes in from. */
  from: 1 | -1;
  onAnswer: (id: string) => void;
  onSwipe: (by: 1 | -1) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const start = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (e: TouchEvent) => {
    const inTable = (e.target as Element).closest(".table-scroll");
    start.current = e.touches.length === 1 && !inTable ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const a = start.current;
    start.current = null;
    if (!a) return;
    const dx = e.changedTouches[0].clientX - a.x;
    const dy = e.changedTouches[0].clientY - a.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.8) onSwipe(dx < 0 ? 1 : -1);
  };

  const ai = labelOf(answer.provider_id);
  return (
    <article onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div key={question.id} className="talk" data-from={from}>
        <header className="talk-ask">
          <p>{number > 0 ? t("answers.where", { n: fmt.number(number), total: fmt.number(total) }) : t("answers.notCounted")}</p>
          <h2>{asQuestion(question.text)}</h2>
        </header>
        <VerdictLine answers={question.answers} names={names} />
        {!question.scored && <p>{t("answers.namedNotScored")}</p>}

        <Tries question={question} answer={answer} filters={filters} labelOf={labelOf} onAnswer={onAnswer} />

        <section key={answer.observation_id} className="talk-say" aria-label={t("answers.said", { ai })}>
          <p className="talk-who">{t("answers.said", { ai })}</p>
          <Order answer={answer} names={names} />
          {answer.response_text.trim() ? <AnswerText text={answer.response_text} mentions={answer.mentions} names={names} /> : <p>{t("answers.blank", { ai })}</p>}
        </section>

        <Details>
          <Facts answer={answer} names={names} runId={runId} />
        </Details>
      </div>
    </article>
  );
}

function VerdictLine({ answers, names }: { answers: Observation[]; names: Record<string, string> }) {
  const t = useT();
  const v = verdictOf(answers);
  const n = v.total;
  const rival = v.rival && { name: names[v.rival.id] ?? v.rival.id, count: v.rival.count };
  if (v.named === n) return <p className="talk-verdict">{t.n("answers.verdict.always", n)}</p>;
  return (
    <p className="talk-verdict">
      {v.named > 0 && t.n("answers.verdict.you", n, { named: v.named })} {rival && <span className="is-rival">{t.n("answers.verdict.rival", n, { rival: rival.name, count: rival.count })}</span>}{" "}
      {v.named === 0 && t(rival ? "answers.verdict.never" : v.anyone ? "answers.verdict.others" : "answers.verdict.nobody")}
    </p>
  );
}

/** One button per AI per try; a glance says which name you. */
function Tries({
  question,
  answer,
  filters,
  labelOf,
  onAnswer,
}: {
  question: Question;
  answer: Observation;
  filters: Filters;
  labelOf: (id: string) => string;
  onAnswer: (id: string) => void;
}) {
  const t = useT();
  const ais = [...new Set(question.answers.map((o) => o.provider_id))];
  const rows = ais.map((ai) => question.answers.filter((o) => o.provider_id === ai));
  const tries = Math.max(...rows.map((r) => r.length));
  const mine = question.answers.filter((o) => o.provider_id === answer.provider_id);
  const named = mine.filter((o) => kindOf(o) === "you").length;

  const word = (o: Observation) => {
    if (!o.response_text.trim()) return t("answers.tries.empty");
    const self = o.mentions.find((m) => m.entity_kind === "self");
    if (self) return self.rank > 0 ? t("answers.tries.you", { rank: self.rank }) : t("answers.tries.youNoRank");
    return t(kindOf(o) === "rival" ? "answers.tries.rival" : "answers.tries.nobody");
  };

  return (
    <div className="tries" role="group" aria-label={t("answers.tries.label")}>
      {rows.map((row, r) => (
        <div key={ais[r]} className="tries-ai">
          <b>{labelOf(ais[r])}</b>
          <div className="pick">
            {Array.from({ length: tries }, (_, i) => {
              const o = row[i];
              if (!o)
                return (
                  <span key={i} className="tries-missing">
                    {t("answers.tries.missing")}
                  </span>
                );
              return (
                <button key={o.observation_id} type="button" className={matches(o, filters) ? undefined : "is-faded"} aria-pressed={o.observation_id === answer.observation_id} onClick={() => onAnswer(o.observation_id)}>
                  <span className="sr-only">
                    {labelOf(ais[r])}, {t("answers.tries.try", { n: i + 1 })}:
                  </span>
                  <i className={`key key-${kindOf(o)}`} aria-hidden="true" />
                  {word(o)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {mine.length > 1 && (
        <p className="small">
          {named > 0 && named < mine.length
            ? t("answers.tries.differs", { ai: labelOf(answer.provider_id), named, n: mine.length })
            : t("answers.tries.why", { n: mine.length })}
        </p>
      )}
    </div>
  );
}

/** The names as this answer ordered them. Names that stay glide to their new place between answers. */
function Order({ answer, names }: { answer: Observation; names: Record<string, string> }) {
  const t = useT();
  const reduced = useReducedMotion();
  const ranked = rankedEntities(answer);
  const you = ranked.some((m) => m.entity_kind === "self");
  if (!answer.response_text.trim()) return null;
  if (!ranked.length) return <p>{t("answers.order.nobody")}</p>;
  return (
    <ol className="order" aria-label={t("answers.order.title")}>
      {ranked.map((m, i) => (
        <motion.li key={m.entity_id} layout={reduced ? false : "position"} transition={{ type: "spring", stiffness: 500, damping: 40 }} className={`is-${m.entity_kind}`}>
          <span className="num">{i + 1}</span>
          {m.entity_kind === "self" ? t("answers.order.you") : mentionLabel(m, answer.response_text, names)}
          {m.entity_kind !== "self" && <span className="sr-only"> ({t(m.entity_kind === "competitor" ? "answers.order.rival" : "answers.order.other")})</span>}
        </motion.li>
      ))}
      {!you && <li className="is-missing">{t("answers.order.missing")}</li>}
    </ol>
  );
}

function Facts({ answer, names, runId }: { answer: Observation; names: Record<string, string>; runId: string }) {
  const t = useT();
  const intentLabel = useIntentLabel();
  const mentions = [...answer.mentions].sort((a, b) => a.char_start - b.char_start);
  const rows: [string, string][] = [
    [t("answers.facts.model"), answer.model_version],
    [t("answers.facts.answerId"), answer.observation_id],
    [t("answers.facts.questionId"), answer.query_id],
    [t("answers.facts.intent"), intentLabel(answer.intent_type)],
    [t("answers.facts.run"), runId],
    [t("answers.facts.length"), t("answers.facts.characters", { n: answer.response_text.length })],
  ];
  return (
    <section className="panel" aria-label={t("answers.facts.title")}>
      <h3>{t("answers.facts.title")}</h3>
      <dl className="pairs is-small">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {mentions.length > 0 && (
        <div className="table-scroll" tabIndex={0}>
          <table>
            <caption>{t("answers.facts.names")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("answers.facts.name")}</th>
                <th scope="col">{t("answers.facts.kind")}</th>
                <th scope="col">{t("answers.facts.place")}</th>
                <th scope="col">{t("answers.facts.passing")}</th>
                <th scope="col">{t("answers.facts.span")}</th>
              </tr>
            </thead>
            <tbody>
              {mentions.map((m, i) => (
                <tr key={i}>
                  <th scope="row">{mentionLabel(m, answer.response_text, names)}</th>
                  <td>{m.entity_kind}</td>
                  <td>{m.rank}</td>
                  <td>{t(m.is_passing_mention ? "answers.facts.yes" : "answers.facts.no")}</td>
                  <td className="num">
                    {m.char_start}–{m.char_end}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
