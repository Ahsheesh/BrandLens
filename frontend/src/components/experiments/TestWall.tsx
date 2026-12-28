// On the wall during a test: the branches the fix is for stand up, and the ones that are only watched step back.
import { useMemo } from "react";
import { BrandStage } from "../../brand/BrandStage";
import { useLatestView } from "../../brand/useView";
import { normalizeQuestion } from "../../tree/model";
import { useFormat, useT } from "../../i18n";

export function TestWall({ questions, targets }: { questions: { key: string; text: string }[]; targets: ReadonlySet<string> }) {
  const t = useT();
  const fmt = useFormat();
  const { view } = useLatestView();
  const raised = useMemo(() => {
    const wanted = new Set(questions.filter((q) => targets.has(q.key)).map((q) => normalizeQuestion(q.text)));
    return new Set((view?.model.branches ?? []).flatMap((p, i) => (wanted.has(normalizeQuestion(p.text)) ? [i] : [])));
  }, [view, questions, targets]);
  return (
    <BrandStage highlight={raised} open>
      <p className="label-score">
        <b>{fmt.number(targets.size)}</b>
        <span>
          <span>{t("experiments.wall.targets")}</span>
          <span>{t.n("experiments.wall.watched", questions.length - targets.size, { n: fmt.number(questions.length - targets.size) })}</span>
        </span>
      </p>
    </BrandStage>
  );
}
