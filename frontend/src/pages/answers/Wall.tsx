// The tree beside the reader is its index: each branch is a question, and going round the branches turns the page.
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { KeyboardEvent } from "react";
import { asQuestion } from "../../brand/describe";
import { Tree } from "../../tree/Tree";
import type { TreeModel } from "../../tree/model";
import { useFormat, useT } from "../../i18n";
import { PlantLabel } from "../../shell/Split";

/** A pointer crossing the tree on its way to the words shouldn't turn the page. */
const REST_MS = 130;

export function Wall({
  model,
  current,
  outside,
  onTurn,
  onRead,
}: {
  model: TreeModel;
  /** The branch being read, or -1 for a question that has none. */
  current: number;
  /** Branches the filters leave out. */
  outside: ReadonlySet<number>;
  onTurn: (i: number) => void;
  /** Pressed on purpose: go and read it. */
  onRead: (i: number) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const timer = useRef(0);
  const n = model.branches.length;
  const branch = model.branches[current];
  const inside = useMemo(() => (outside.size ? new Set(model.branches.map((_, i) => i).filter((i) => !outside.has(i))) : null), [model, outside]);

  useEffect(() => () => clearTimeout(timer.current), []);
  const choose = useCallback(
    (i: number | null) => {
      clearTimeout(timer.current);
      if (i === null || i === current || outside.has(i)) return;
      timer.current = window.setTimeout(() => onTurn(i), REST_MS);
    },
    [current, outside, onTurn],
  );

  // The tree's own arrow keys start from the branch under the pointer; here they start from the page.
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const end = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (!by && end === null) return;
    e.preventDefault();
    e.stopPropagation();
    let to = end ?? (current < 0 ? (by > 0 ? 0 : n - 1) : (current + by + n) % n);
    const step = by || (end === 0 ? 1 : -1);
    for (let tries = 0; outside.has(to) && tries < n; tries++) to = (to + step + n) % n;
    if (!outside.has(to)) onTurn(to);
  };

  const value = (i: number) => {
    const p = model.branches[i];
    return p ? t("answers.wall.value", { n: i + 1, total: n, question: asQuestion(p.text), named: p.named, answers: p.total }) : "";
  };

  return (
    <div className="answers-wall" onKeyDownCapture={onKey}>
      <Tree model={model} label={t("answers.wall.label")} valueText={value} onChoose={choose} onOpen={onRead} current={branch ? current : null} highlight={inside} />
      <PlantLabel>
        {branch ? (
          <>
            <p className="label-where">{t("answers.where", { n: fmt.number(current + 1), total: fmt.number(n) })}</p>
            <p className="label-score">
              <b>{fmt.number(branch.named)}</b>
              <span>
                <span>{t("answers.wall.of", { total: fmt.number(branch.total) })}</span>
              </span>
            </p>
          </>
        ) : (
          <p className="label-question">{t("answers.wall.own")}</p>
        )}
      </PlantLabel>
    </div>
  );
}
