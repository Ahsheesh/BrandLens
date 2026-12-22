import type { BrandFacts, SourceAnswer } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { KIND_KEY } from "../dashboard/answerHighlight";
import { confirmedValue, factName } from "../truth/factsModel";
import { ReadMore } from "../ui/ReadMore";
import { citedPages, distinctWrongFacts, hostOf, isLinkable, replayPieces } from "./sourceModel";

const LINES = 14;

/** One answer the way a customer reads it: your name, rivals, wrong facts and cited pages marked. */
export function AnswerReplay({ answer, facts, practice, selectedPage }: { answer: SourceAnswer; facts: BrandFacts | null; practice: boolean; selectedPage: string | null }) {
  const t = useT();
  const fmt = useFormat();
  const pages = citedPages(answer.citations);
  const wrong = distinctWrongFacts(answer.wrong_facts);
  const kinds = new Set(answer.mentions.map((m) => m.entity_kind));

  return (
    <article className="card replay">
      <p className="sample-label">{t("sources.replay.asked")}</p>
      <h3 className="sample-question">{answer.query_text}</h3>
      <p className="sample-label">{t(practice ? "sources.replay.practice" : "sources.replay.answered")}</p>
      <ReadMore lines={LINES} className="sample-answer">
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
              <span className="muted small">{hostOf(p.url)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted small">{t("sources.replay.noPages")}</p>
      )}

      {(kinds.size > 0 || wrong.length > 0) && (
        <p className="sample-legend small">
          <span className="muted">{t("dashboard.sample.legend")}</span>
          {(["self", "competitor", "discovered"] as const)
            .filter((k) => kinds.has(k))
            .map((k) => (
              <mark key={k} className={`hl hl-${k}`}>
                {t(KIND_KEY[k])}
              </mark>
            ))}
          {wrong.length > 0 && <span className="replay-wrong">{t("sources.replay.wrong")}</span>}
        </p>
      )}
    </article>
  );
}
