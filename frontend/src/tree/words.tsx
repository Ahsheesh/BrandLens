// What the plant label says: the score while nothing is chosen, and one question while a branch is.
import NumberFlow from "@number-flow/react";
import { ArrowRight } from "lucide-react";
import { asQuestion, branchVerdict } from "../brand/describe";
import { shownScore } from "../brand/view";
import { useFormat, useT } from "../i18n";
import type { TreeModel } from "./model";

export function ScoreWords({ score, range }: { score: number | null; range: [number, number] | null }) {
  const t = useT();
  const fmt = useFormat();
  if (score === null) return null;
  return (
    <p className="label-score">
      <b>
        <NumberFlow value={shownScore(score)} />
      </b>
      <span>
        <span>{t("app.score.outOf")}</span>
        <span>{range ? t("app.score.range", { lo: fmt.number(Math.round(range[0])), hi: fmt.number(Math.round(range[1])) }) : t("app.score.noRange")}</span>
      </span>
    </p>
  );
}

export function BranchWords({ model, index, names, onOpen }: { model: TreeModel; index: number; names: Record<string, string>; onOpen?: (i: number) => void }) {
  const t = useT();
  const branch = model.branches[index];
  if (!branch) return null;
  return (
    <>
      <p className="label-where">{t("app.tree.where", { n: index + 1, total: model.branches.length })}</p>
      <p className="label-question">{asQuestion(branch.text)}</p>
      <p className="label-dots" aria-hidden="true">
        {branch.answers.map((a) => (
          <span key={a.id} className={`key key-${a.kind}`} />
        ))}
      </p>
      <p className="label-verdict">{branchVerdict(branch, names, t)}</p>
      {onOpen && (
        <button type="button" className="link-arrow" tabIndex={-1} onClick={() => onOpen(index)}>
          <span>{t("app.tree.read")}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

/** Three colours, three words. */
export function TreeKey({ className = "" }: { className?: string }) {
  const t = useT();
  return (
    <ul className={`tree-key ${className}`}>
      <li>
        <span className="key key-you" aria-hidden="true" />
        {t("app.key.you")}
      </li>
      <li>
        <span className="key key-rival" aria-hidden="true" />
        {t("app.key.rival")}
      </li>
      <li>
        <span className="key key-nobody" aria-hidden="true" />
        {t("app.key.nobody")}
      </li>
    </ul>
  );
}
