// Every single answer as a dot: one column for each question, the answers that say your name at the bottom. The same facts
// as the plant's leaves, laid out to be counted. The words beside it carry the figures, so it is hidden from screen readers.
import { useMemo } from "react";
import type { Branch } from "./model";

const RANK = { you: 0, rival: 1, nobody: 2 } as const;
const PITCH = 16;

export interface AnswerGridProps {
  branches: readonly Branch[];
  /** Has this answer been read? `of`: which question, `nth`: from the bottom. Without it all of them have. */
  isRead?: (of: number, nth: number) => boolean;
  /** The question to bring forward. */
  chosen?: number | null;
  highlight?: ReadonlySet<number> | null;
  className?: string;
}

export function AnswerGrid({ branches, isRead, chosen = null, highlight = null, className = "" }: AnswerGridProps) {
  const columns = useMemo(() => branches.map((b) => b.answers.map((a) => a.kind).sort((a, b2) => RANK[a] - RANK[b2])), [branches]);
  const rows = Math.max(1, ...columns.map((c) => c.length));
  const talking = chosen !== null || !!highlight?.size;
  return (
    <svg className={`answer-grid ${className}`} viewBox={`0 0 ${columns.length * PITCH} ${rows * PITCH}`} aria-hidden="true">
      {columns.map((kinds, of) => (
        <g key={of} data-on={!talking || chosen === of || (chosen === null && highlight?.has(of)) || undefined}>
          {kinds.map((kind, nth) => {
            const read = !isRead || isRead(of, nth);
            return <circle key={nth} data-kind={read ? kind : undefined} cx={(of + 0.5) * PITCH} cy={(rows - nth - 0.5) * PITCH} r={read ? (kind === "you" ? 4.6 : kind === "rival" ? 3.6 : 1.5) : 1} />;
          })}
        </g>
      ))}
    </svg>
  );
}
