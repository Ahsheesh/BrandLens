// The tree beside your questions: every question we ask is a branch or, where AI doesn't name you yet, the outline of
// one. Switch a question off and its branch lets go; add one and there is a new outline. Pure.
import { blankTree, normalizeQuestion } from "../../tree/model";
import type { TreeModel } from "../../tree/model";

export interface Asked {
  text: string;
  enabled: boolean;
}

export interface QuestionBranches {
  model: TreeModel;
  shed: Set<number>;
  hoped: Set<number>;
  /** Questions where at least one answer named you, of those still asked. */
  lit: number;
}

export function questionBranches(checked: TreeModel | null, asked: readonly Asked[]): QuestionBranches {
  const on = new Set(asked.filter((q) => q.enabled && q.text.trim()).map((q) => normalizeQuestion(q.text)));
  if (!checked) return { model: blankTree(on.size), shed: new Set(), hoped: new Set(), lit: 0 };
  const known = new Set(checked.branches.map((p) => normalizeQuestion(p.text)));
  const fresh = [...on].filter((key) => !known.has(key));
  const model = fresh.length ? { ...checked, branches: [...checked.branches, ...blankTree(fresh.length).branches.map((p, i) => ({ ...p, id: `new-${i}`, text: fresh[i] }))] } : checked;
  const shed = new Set<number>();
  const hoped = new Set<number>();
  let lit = 0;
  model.branches.forEach((p, i) => {
    if (!on.has(normalizeQuestion(p.text))) shed.add(i);
    else if (p.named > 0) lit++;
    else hoped.add(i);
  });
  return { model, shed, hoped, lit };
}
