// You and one rival on the same wall, each as tall as the number of answers that name you. Or their branches in your gaps.
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { asQuestion, treeLabel, branchVerdict } from "../../brand/describe";
import type { Rival } from "../../brand/view";
import { Tree } from "../../tree/Tree";
import { treeCounts } from "../../tree/model";
import type { TreeModel } from "../../tree/model";
import { RivalTree } from "../../tree/RivalTree";
import { BranchWords } from "../../tree/words";
import { useFormat, useT } from "../../i18n";
import { PlantLabel } from "../../shell/Split";

export function Duel({ model, rival, names, wins, joined, onOpen }: {
  model: TreeModel;
  rival: Rival;
  names: Record<string, string>;
  /** Branches of questions where AI names them and never you. */
  wins: ReadonlySet<number>;
  /** Their branches stand in your gaps, and their own tree is gone. */
  joined: boolean;
  onOpen: (i: number) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const [chosen, setChosen] = useState<number | null>(null);
  const { named } = treeCounts(model);
  const fills = useMemo(() => model.branches.map((p) => p.rival), [model]);
  const tallest = Math.max(named, rival.named, 1);
  const rise = (n: number) => ({ "--rise": joined ? 1 : n / tallest }) as CSSProperties;

  return (
    <>
      <div className="duel" data-joined={joined || undefined}>
        <div className="duel-you" style={rise(named)}>
          <Tree
            model={model}
            label={`${t("rivals.wall.label", { rival: rival.name })} ${treeLabel(model, t)}`}
            valueText={(i) => `${asQuestion(model.branches[i].text)} ${branchVerdict(model.branches[i], names, t)}`}
            highlight={joined ? wins : null}
            withRival={joined}
            open
            onChoose={setChosen}
            onOpen={onOpen}
          />
        </div>
        <RivalTree key={rival.id} id={rival.id} className="duel-them" fills={fills} risen={joined ? 0 : 1} depth={-0.35} style={rise(rival.named)} />
      </div>
      <PlantLabel className="duel-label">
        {chosen !== null ? (
          <BranchWords model={model} index={chosen} names={names} onOpen={onOpen} />
        ) : (
          <dl className="duel-score">
            <div>
              <dt>{t("rivals.you")}</dt>
              <dd>{fmt.number(named)}</dd>
            </div>
            <div>
              <dt>{rival.name}</dt>
              <dd>{fmt.number(rival.named)}</dd>
            </div>
          </dl>
        )}
      </PlantLabel>
    </>
  );
}
