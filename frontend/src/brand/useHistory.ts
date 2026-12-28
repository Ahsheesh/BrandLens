// The last few checks as dials, for Analysis and the story.
import { useEffect, useState } from "react";
import type { Snapshot } from "../api/types";
import { buildTree } from "../tree/model";
import type { TreeModel } from "../tree/model";
import { loadAnswers } from "./useAnswers";

/** Dial per run id; a check whose answers can't load simply stays without one. */
export function useTreeHistory(brandKey: string, snapshots: Snapshot[], labelOf: (id: string) => string): Map<string, TreeModel> {
  const [models, setModels] = useState<{ brandKey: string; map: Map<string, TreeModel> }>({ brandKey, map: new Map() });
  const ids = snapshots.map((s) => s.run_id).join(",");
  useEffect(() => {
    let cancelled = false;
    for (const s of snapshots) {
      loadAnswers(brandKey, s.run_id).then(
        (answers) => {
          if (cancelled) return;
          setModels((prev) => {
            const map = new Map(prev.brandKey === brandKey ? prev.map : []);
            map.set(s.run_id, buildTree(answers, { labelOf, metrics: s.metrics_v2 }));
            return { brandKey, map };
          });
        },
        () => {},
      );
    }
    return () => {
      cancelled = true;
    };
    // `ids` stands for `snapshots`, which is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandKey, ids, labelOf]);
  return models.brandKey === brandKey ? models.map : new Map();
}
