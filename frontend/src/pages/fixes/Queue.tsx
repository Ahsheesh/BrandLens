// Every fix, in order. Picking one makes it the job at the top of the page.
import { useState } from "react";
import { BOARD_COLUMNS } from "../../api/types";
import type { BoardColumn } from "../../api/types";
import type { BoardCard, BoardColumnView } from "../../components/board/boardModel";
import { T, useFormat, useT } from "../../i18n";
import type { MoveWords } from "./words";

type Filter = "todo" | "doing" | "done" | "dismissed";
const FILTERS: { id: Filter; columns: BoardColumn[] }[] = [
  { id: "todo", columns: ["suggested", "saved"] },
  { id: "doing", columns: ["in_progress"] },
  { id: "done", columns: ["done"] },
  { id: "dismissed", columns: ["rejected"] },
];

export interface QueueProps {
  columns: BoardColumnView[];
  /** Open fixes in autopilot's order. */
  order: BoardCard[];
  currentKey: string | null;
  wordsFor: (card: BoardCard) => MoveWords | null;
  titleOf: (card: BoardCard) => string;
  onPick: (card: BoardCard) => void;
  onStatus: (key: string, to: BoardColumn) => void;
  onRemove: (key: string) => void;
  /** When the latest check finished: a fix finished after that hasn't been measured yet. */
  since: string | null;
}

export function Queue({ columns, order, currentKey, wordsFor, titleOf, onPick, onStatus, onRemove, since }: QueueProps) {
  const t = useT();
  const fmt = useFormat();
  const [filter, setFilter] = useState<Filter>("todo");
  const inColumns = (ids: BoardColumn[]) => columns.filter((c) => ids.includes(c.id)).flatMap((c) => c.cards);
  const counts = Object.fromEntries(FILTERS.map((f) => [f.id, inColumns(f.columns).length])) as Record<Filter, number>;
  const rank = new Map(order.map((c, i) => [c.key, i]));
  const rows = inColumns(FILTERS.find((f) => f.id === filter)!.columns).sort((a, b) => (rank.get(a.key) ?? 999) - (rank.get(b.key) ?? 999));
  const extras = counts.doing + counts.done + counts.dismissed > 0;

  return (
    <section className="panel" aria-labelledby="queue-title">
      <h2 id="queue-title">{t("fixes.queue.title")}</h2>
      {extras && (
        <div className="pick" role="group" aria-label={t("fixes.queue.show")}>
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {t(`fixes.queue.${f.id}`)} <span className="pick-count num">{fmt.number(counts[f.id])}</span>
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="muted">{t("fixes.queue.empty")}</p>
      ) : (
        <ol className="jobs">
          {rows.map((card, i) => {
            const words = wordsFor(card);
            const title = words?.title ?? titleOf(card);
            const early = card.column === "done" && !!card.updatedAt && !!since && card.updatedAt > since;
            const inside = (
              <>
                <span className="jobs-rank num" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="jobs-words">
                  <b>{title}</b>
                  <span>{words ? <T k={words.why.key} vars={words.why.vars} /> : t("fixes.queue.gone")}</span>
                  {words && (
                    <small>
                      {words.gain} · {words.effort}
                    </small>
                  )}
                  {early && <small>{t("fixes.tooEarly")}</small>}
                </span>
              </>
            );
            return (
              <li key={card.key}>
                {words ? (
                  <button type="button" className="jobs-pick" aria-current={card.key === currentKey || undefined} onClick={() => onPick(card)}>
                    {inside}
                  </button>
                ) : (
                  <div className="jobs-pick">{inside}</div>
                )}
                {words ? (
                  <select value={card.column} aria-label={t("fixes.queue.status", { title })} onChange={(e) => onStatus(card.key, e.target.value as BoardColumn)}>
                    {BOARD_COLUMNS.map((c) => (
                      <option key={c} value={c}>
                        {t(`fixes.status.${c}`)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => onRemove(card.key)}>
                    {t("fixes.queue.remove")}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
