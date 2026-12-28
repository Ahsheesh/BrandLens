// Everything a screen says about one check, worked out from its snapshot and answers. Pure, so the
// real screens and the illustration on the front page go through exactly the same code.
import type { Gap, Observation, Recommendation, Snapshot } from "../api/types";
import { buildTree, treeCounts, treeScore } from "../tree/model";
import type { TreeCounts, TreeModel } from "../tree/model";

export interface Rival {
  id: string;
  name: string;
  /** Answers naming them, of those answered. */
  named: number;
  /** Answers naming them and not you. */
  without: number;
  score: number | null;
}

export interface CheckView {
  model: TreeModel;
  /** The Visibility Index (0–100), or null when nothing was answered. */
  score: number | null;
  range: [number, number] | null;
  /** Every counted answer: what sentences and legends say. */
  counts: TreeCounts;
  rivals: Rival[];
}

const scoredOnly = (obs: Observation[]) => obs.filter((o) => o.scored !== false);
const namesYou = (o: Observation) => o.mentions.some((m) => m.entity_kind === "self");

export function rivalsOf(observations: Observation[], snapshot: Snapshot): Rival[] {
  const names = snapshot.entities ?? {};
  const metrics = snapshot.metrics_v2;
  const seen = new Map<string, { named: number; without: number }>();
  for (const id of Object.keys(names)) if (id !== (metrics?.self_id ?? "self")) seen.set(id, { named: 0, without: 0 });
  for (const o of scoredOnly(observations)) {
    const here = new Set(o.mentions.filter((m) => m.entity_kind === "competitor").map((m) => m.entity_id));
    for (const id of here) {
      const row = seen.get(id) ?? { named: 0, without: 0 };
      row.named++;
      if (!namesYou(o)) row.without++;
      seen.set(id, row);
    }
  }
  return [...seen]
    .map(([id, v]) => ({ id, name: names[id] ?? id, ...v, score: metrics?.entities[id]?.vi ?? null }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.named - a.named || a.name.localeCompare(b.name));
}

/** A score as every screen writes it: one decimal under 10, where a point matters. */
export function shownScore(v: number): number {
  return Number(v.toFixed(Math.abs(v) < 10 ? 1 : 0));
}

/** Your score and its range, as the check stored them. */
export function scoreOf(snapshot: Snapshot | null | undefined): { score: number | null; range: [number, number] | null } {
  const m = snapshot?.metrics_v2;
  const self = m ? m.entities[m.self_id] : undefined;
  return { score: self?.vi ?? null, range: self?.ci ?? null };
}

export function checkView(snapshot: Snapshot, observations: Observation[], labelOf: (id: string) => string): CheckView {
  const model = buildTree(observations, { labelOf, metrics: snapshot.metrics_v2 });
  const { score, range } = scoreOf(snapshot);
  return { model, score: score ?? treeScore(model), range, counts: treeCounts(model), rivals: rivalsOf(observations, snapshot) };
}

/** The evidence behind a suggestion or a gap: the answers to light up. */
export function evidenceOf(snapshot: Snapshot, rec: Pick<Recommendation, "gap_id" | "evidence_refs"> | Gap): string[] {
  const gap = snapshot.gaps.find((g) => g.gap_id === rec.gap_id);
  return rec.evidence_refs.length ? rec.evidence_refs : (gap?.evidence_refs ?? []);
}

/** Questions where nobody names you, the ones rivals win first. */
export function missedQuestions(model: TreeModel): { index: number; text: string; rivals: number; answers: number }[] {
  return model.branches
    .map((s, index) => ({ index, text: s.text, named: s.named, rivals: s.answers.filter((a) => a.kind === "rival").length, answers: s.total }))
    .filter((q) => q.named === 0 && q.answers > 0)
    .sort((a, b) => b.rivals - a.rivals)
    .map(({ named: _named, ...q }) => q);
}

/** Questions where the rival is named at least once and you never are, biggest first. */
export function onlyTheyWin(observations: Observation[], rivalId: string) {
  const byQ = new Map<string, { id: string; text: string; refs: string[]; you: boolean }>();
  for (const o of scoredOnly(observations)) {
    const row = byQ.get(o.query_id) ?? { id: o.query_id, text: o.query_text, refs: [], you: false };
    if (namesYou(o)) row.you = true;
    if (o.mentions.some((m) => m.entity_id === rivalId)) row.refs.push(o.observation_id);
    byQ.set(o.query_id, row);
  }
  return [...byQ.values()].filter((q) => !q.you && q.refs.length > 0).sort((a, b) => b.refs.length - a.refs.length);
}
