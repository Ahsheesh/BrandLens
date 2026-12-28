// The tree beside every page of a business: its latest check, with the score in the ground under it. Point at a branch
// and the words there are about that question. A page can hand it something else to show.
import { ScanSearch } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Tree } from "../tree/Tree";
import type { TreeProps } from "../tree/Tree";
import { blankTree } from "../tree/model";
import type { TreeModel } from "../tree/model";
import { BranchWords, ScoreWords } from "../tree/words";
import { useT } from "../i18n";
import { useBrandData } from "../pages/brand/BrandContext";
import { pageOf, brandPath } from "../shell/paths";
import { PlantLabel } from "../shell/Split";
import { asQuestion, treeLabel, branchVerdict } from "./describe";
import { useLatestView } from "./useView";

type Shown = Pick<TreeProps, "highlight" | "open" | "withRival" | "shed" | "hoped" | "current" | "pose" | "tour" | "onOpen">;

export function BrandStage({ model, score, range, names, note, children, onChoose, ...shown }: Shown & {
  /** Instead of the latest check. */
  model?: TreeModel | null;
  score?: number | null;
  range?: [number, number] | null;
  names?: Record<string, string>;
  /** A line under the score. */
  note?: ReactNode;
  /** Instead of the score, while no branch is chosen. */
  children?: ReactNode;
  onChoose?: (i: number | null) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { brandKey, latest, questions, status } = useBrandData();
  const { view } = useLatestView();
  const [chosen, setChosen] = useState<number | null>(null);
  const blank = useMemo(() => blankTree(questions?.scored_count || 17), [questions?.scored_count]);
  const own = model === undefined;
  const drawn = (own ? view?.model : model) ?? blank;
  const asked = drawn.branches.some((p) => p.total > 0);
  const called = names ?? latest?.entities ?? {};

  const choose = useCallback(
    (i: number | null) => {
      setChosen(i);
      onChoose?.(i);
    },
    [onChoose],
  );
  const read = useCallback(
    (i: number) => {
      const branch = drawn.branches[i];
      if (branch?.answers.length) navigate(`${brandPath(brandKey, "answers")}?refs=${encodeURIComponent(branch.answers.map((a) => a.id).join(","))}`);
    },
    [drawn, navigate, brandKey],
  );
  const onOpen = shown.onOpen ?? read;
  const at = chosen !== null && chosen < drawn.branches.length ? chosen : null;

  return (
    <>
      <Tree
        {...shown}
        model={drawn}
        label={treeLabel(drawn, t)}
        valueText={asked ? (i) => t("app.tree.value", { n: i + 1, question: asQuestion(drawn.branches[i].text), verdict: branchVerdict(drawn.branches[i], called, t) }) : undefined}
        onOpen={asked ? onOpen : undefined}
        onChoose={choose}
        unfold={brandKey}
      />
      <PlantLabel>
        {asked && at !== null ? (
          <BranchWords model={drawn} index={at} names={called} onOpen={onOpen} />
        ) : (
          children ??
          (asked ? (
            <>
              <ScoreWords score={own ? (view?.score ?? null) : (score ?? null)} range={own ? (view?.range ?? null) : (range ?? null)} />
              {note}
            </>
          ) : status !== "ready" || latest || pageOf(pathname) === "check" ? null : (
            <>
              <p className="label-question">{t("app.tree.asleep")}</p>
              {/* The other pages have this button next to the tree. */}
              {pageOf(pathname) === "details" && (
                <Link to={brandPath(brandKey, "check")} className="btn btn-primary">
                  <ScanSearch size={18} aria-hidden="true" />
                  {t("hub.first.cta")}
                </Link>
              )}
            </>
          ))
        )}
      </PlantLabel>
    </>
  );
}
