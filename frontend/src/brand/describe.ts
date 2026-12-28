// How a question and an answer are put into words, the same way on every screen.
import type { Observation } from "../api/types";
import { treeCounts } from "../tree/model";
import type { TreeModel, Branch } from "../tree/model";
import type { TFunction } from "../i18n";

const ASKS = /^(who|what|which|where|when|why|how|is|are|can|could|do|does|should|will)\b/i;

/** Questions are stored the way people type them ("how do I find…"); this gives them a capital and a "?". */
export function asQuestion(text: string): string {
  const s = text.trim();
  if (!/^[a-z]/i.test(s)) return s;
  return s[0].toUpperCase() + s.slice(1) + (ASKS.test(s) && !/[?.!]$/.test(s) ? "?" : "");
}

/** The whole ring, for someone who can't see it. */
export function treeLabel(model: TreeModel, t: TFunction): string {
  const c = treeCounts(model);
  return c.answers ? t("app.tree.label", { questions: c.questions, named: c.named, answers: c.answers }) : t("app.tree.labelEmpty");
}

/** One slice in a sentence: who AI named when it was asked this. */
export function branchVerdict(s: Branch, names: Record<string, string>, t: TFunction): string {
  if (s.named > 0) return s.named === s.total ? t("app.tree.always") : t("app.tree.some", { named: s.named, total: s.total });
  const top = s.others[0];
  return top ? t("app.tree.rival", { rival: names[top.id] ?? top.id, count: top.count, total: s.total }) : t("app.tree.nobody");
}

/** What one answer says about you, in a few words. */
export function answerVerdict(o: Observation | undefined, names: Record<string, string>, t: TFunction): string {
  if (!o) return t("app.answer.none");
  const self = o.mentions.find((m) => m.entity_kind === "self");
  if (self) return self.rank > 0 ? t("app.answer.you", { rank: self.rank }) : t("app.answer.youNoRank");
  const rival = o.mentions.filter((m) => m.entity_kind === "competitor").sort((a, b) => a.rank - b.rank)[0];
  return rival ? t("app.answer.rival", { rival: names[rival.entity_id] ?? rival.entity_id }) : t("app.answer.nobody");
}
