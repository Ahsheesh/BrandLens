// The made-up tree in a "nothing yet" picture. It is always labelled as an example where it is shown.
import { blankTree } from "../../tree/model";
import type { TreeModel } from "../../tree/model";

/** `lit`: which branches are there, and how long. */
export function exampleTree(questions: number, lit: Record<number, number>): TreeModel {
  const model = blankTree(questions);
  return { ...model, branches: model.branches.map((p, i) => (lit[i] ? { ...p, fill: lit[i], named: 1, total: 1 } : { ...p, total: 1 })) };
}
