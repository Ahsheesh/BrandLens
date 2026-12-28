// Every question as a small sprig with one leaf for each answer: what the plant above shows, laid side by side so that no
// question hides another. For a mouse or a finger. The plant itself answers to the keyboard and carries the words, so this
// is hidden from screen readers.
import { useMemo } from "react";
import type { PointerEvent } from "react";
import type { AnswerKind, Branch } from "./model";

/** A leaf that grows upwards from its stalk. */
const LEAF = "M0 0C3.4-2.2 3.9-6.8 0-11C-3.9-6.8-3.4-2.2 0 0Z";
const RANK: Record<AnswerKind, number> = { you: 0, rival: 1, nobody: 2 };
const PITCH = 27;
const HIGH = 54;

export function LeafMark({ kind }: { kind: AnswerKind }) {
  return (
    <svg className="leaf-mark" width="12" height="14" viewBox="-5 -12 10 13" aria-hidden="true">
      <path d={LEAF} data-kind={kind} />
    </svg>
  );
}

export interface SprigsProps {
  branches: readonly Branch[];
  /** The question to bring forward. */
  chosen?: number | null;
  highlight?: ReadonlySet<number> | null;
  onPoint: (i: number) => void;
  onOpen: (i: number) => void;
}

export function Sprigs({ branches, chosen = null, highlight = null, onPoint, onOpen }: SprigsProps) {
  // From the stem outwards, as on the plant: yours, somebody else's, nobody's.
  const kinds = useMemo(() => branches.map((b) => b.answers.map((a) => a.kind).sort((a, b2) => RANK[a] - RANK[b2])), [branches]);
  const most = Math.max(1, ...kinds.map((k) => k.length));
  const step = Math.min(12, (HIGH - 19) / Math.max(1, most - 1));
  const size = Math.min(1.3, 0.4 + step / 13);
  const talking = chosen !== null || !!highlight?.size;
  const under = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(kinds.length - 1, Math.floor(((e.clientX - box.left) / box.width) * kinds.length)));
  };
  return (
    <svg
      className="sprigs"
      viewBox={`0 0 ${kinds.length * PITCH} ${HIGH}`}
      style={{ maxWidth: kinds.length * PITCH }}
      aria-hidden="true"
      onPointerMove={(e) => onPoint(under(e))}
      onPointerDown={(e) => onPoint(under(e))}
      onClick={(e) => onOpen(under(e as unknown as PointerEvent<SVGSVGElement>))}
    >
      {/* All of it can be pointed at, not only the leaves. */}
      <rect width="100%" height="100%" />
      {kinds.map((row, i) => {
        const top = HIGH - 3 - step * (row.length - 1);
        return (
          <g key={i} data-on={!talking || chosen === i || (chosen === null && highlight?.has(i)) || undefined} transform={`translate(${(i + 0.5) * PITCH} 0)`}>
            <path className="sprig-stem" d={`M0 ${HIGH}V${top}`} />
            {row.map((kind, nth) => {
              const last = nth === row.length - 1;
              const lean = last ? (row.length > 1 ? (nth % 2 ? 9 : -9) : 0) : nth % 2 ? 56 : -56;
              return <path key={nth} d={LEAF} data-kind={kind} transform={`translate(0 ${HIGH - 3 - step * nth}) rotate(${lean}) scale(${size})`} />;
            })}
          </g>
        );
      })}
    </svg>
  );
}
