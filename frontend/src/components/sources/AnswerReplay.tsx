import type { BrandFacts, SourceAnswer } from "../../api/types";
import { asQuestion } from "../../brand/describe";
import { useFormat, useT } from "../../i18n";
import { KIND_KEY } from "../dashboard/answerHighlight";
import { confirmedValue, factName } from "../truth/factsModel";
import { ReadMore } from "../ui/ReadMore";
import { citedPages, distinctWrongFacts, hostOf, isLinkable, replayPieces } from "./sourceModel";

const LINES = 8;

/** One answer the way a customer reads it: your name, rivals, wrong facts and cited pages marked. */
export function AnswerReplay({ answer, facts, practice, selectedPage }: { answer: SourceAnswer; facts: BrandFacts | null; practice: boolean; selectedPage: string | null }) {
  const t = useT();
  const fmt = useFormat();
  const pages = citedPages(answer.citations);
  const wrong = distinctWrongFacts(answer.wrong_facts);

  return (
    <article className="replay">
      <h4>{asQuestion(answer.query_text)}</h4>
      {practice && <p className="small muted">{t("sources.replay.practice")}</p>}
      <ReadMore lines={LINES} className="ai-words replay-words">
        {replayPieces(answer).map((piece, i) => {
          if (piece.type === "cite") {
            const page = pages[piece.number - 1];
            return (
              <sup key={i} className={`replay-cite${piece.page_id === selectedPage ? " is-selected" : ""}`} title={page ? page.title || hostOf(page.url) : undefined}>
                <span className="sr-only">{t("sources.replay.pageNumber", { n: piece.number })}</span>
                <span aria-hidden="true">{piece.number}</span>
              </sup>
            );
          }
          const body = piece.mention ? (
            <mark className={`hl hl-${piece.mention}`} title={t(KIND_KEY[piece.mention])}>
              {piece.text}
            </mark>
          ) : (
            piece.text
          );
          return piece.wrong ? (
            <span key={i} className="replay-wrong" title={t("sources.replay.wrong")}>
              {body}
            </span>
          ) : (
            <span key={i}>{body}</span>
          );
        })}
      </ReadMore>

      {wrong.length > 0 && (
        <ul className="replay-wrong-list">
          {wrong.map((w) => (
            <li key={`${w.fact}|${w.said}`}>
              <strong>{factName(w.fact, t)}</strong>: {t("sources.replay.said", { said: w.said.replace(/[\s.,;:]+$/, "") })}{" "}
              {facts && t("modules.truth.youSaid", { value: confirmedValue(w.fact, facts, t, fmt) })}
            </li>
          ))}
        </ul>
      )}

      {pages.length > 0 ? (
        <ol className="replay-pages">
          {pages.map((p) => (
            <li key={p.page_id} className={p.page_id === selectedPage ? "is-selected" : undefined}>
              {isLinkable(p.url) ? (
                <a href={p.url} target="_blank" rel="noopener noreferrer nofollow">
                  {p.title || hostOf(p.url)}
                </a>
              ) : (
                p.title || hostOf(p.url)
              )}{" "}
              <span className="muted">{hostOf(p.url)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="small muted">{t("sources.replay.noPages")}</p>
      )}
    </article>
  );
}
