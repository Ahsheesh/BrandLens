// The tree, as data. Pure: no React, no drawing.
//
// One branch = one question your customers ask. A branch grows when AI says your name: more often, and nearer the top of its
// list, grows it longer. How full a branch is, is that question's share of the Visibility Index, so "the score is how full
// the tree is" is literally true: 100 × the mean fill (each question weighted by its answers) = the stored index
// (tree/model.test.ts). How long that makes the branch on the screen is geometry.ts's business (`growth`).
//
// The backend weights answers by list place (visibility.py). The frontend gets those exact totals per question
// (metrics_v2.per_question). Without them (old checks, or one AI alone) the weight is worked out from the mention's rank.
import type { MetricsV2, Observation } from "../api/types";

export type AnswerKind = "you" | "rival" | "nobody";

export interface BranchAnswer {
  id: string;
  ai: string;
  kind: AnswerKind;
  /** Rivals named in it, first named first. */
  rivals: string[];
}

export interface Branch {
  id: string;
  text: string;
  /** 0–1: how full it is for you. */
  fill: number;
  /** 0–1: how full it is for the chosen rival (0 when none is chosen). */
  rival: number;
  /** 0–1: while a check runs, how much of it has been answered. */
  heard: number;
  /** Answers that name you, of `total`. */
  named: number;
  total: number;
  /** Everyone else named, most often first. */
  others: { id: string; count: number }[];
  answers: BranchAnswer[];
}

export interface TreeModel {
  branches: Branch[];
  ais: { id: string; label: string }[];
}

/** Same normalisation as `question_key` in visibility.py, without the hash. */
export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[?.! ]+$/, "");
}

/** The list-place weight of rank 1, 2, 3…: 1 / log2(1 + rank), as visibility.py freezes it. */
export function rankWeight(rank: number, passing = false): number {
  const slot = Math.min(Math.max(1, Math.round(rank)), 10);
  return (1 / Math.log2(1 + slot)) * (passing ? 0.25 : 1);
}

export function kindOf(o: Observation): AnswerKind {
  if (o.mentions.some((m) => m.entity_kind === "self")) return "you";
  return o.mentions.some((m) => m.entity_kind === "competitor") ? "rival" : "nobody";
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

export interface BuildOptions {
  labelOf: (providerId: string) => string;
  metrics?: MetricsV2 | null;
  /** Also work out how full each branch is for this rival. */
  rival?: string | null;
  /** Only this AI's answers. */
  ai?: string | null;
}

export function buildTree(observations: Observation[], opts: BuildOptions): TreeModel {
  const ais = new Map<string, string>();
  const byQ = new Map<string, { id: string; text: string; key: string; obs: Observation[] }>();
  const scored = observations.filter((o) => o.scored !== false && (!opts.ai || o.provider_id === opts.ai));
  // Stable order: by query id where it is numeric ("q0", "q1"…), else first appearance.
  const ordered = [...scored].sort((a, b) => a.query_id.localeCompare(b.query_id, undefined, { numeric: true }));
  for (const o of ordered) {
    const key = normalizeQuestion(o.query_text);
    const row = byQ.get(key) ?? { id: o.query_id, text: o.query_text, key, obs: [] };
    row.obs.push(o);
    byQ.set(key, row);
    if (!ais.has(o.provider_id)) ais.set(o.provider_id, opts.labelOf(o.provider_id));
  }

  // Exact weight per answer that names you, shared out from the question's stored index.
  const exact = new Map<string, number>();
  for (const v of Object.values(opts.metrics?.per_question ?? {})) {
    if (v.named > 0) exact.set(normalizeQuestion(v.text), (v.vi * v.answers) / 100 / v.named);
  }

  const branches = [...byQ.values()].map((q): Branch => {
    let you = 0;
    let rival = 0;
    let named = 0;
    const others = new Map<string, number>();
    const answers = q.obs.map((o): BranchAnswer => {
      const self = o.mentions.find((m) => m.entity_kind === "self");
      if (self) {
        named++;
        you += exact.get(q.key) ?? rankWeight(self.rank, self.is_passing_mention);
      }
      const here = [...new Set([...o.mentions].filter((m) => m.entity_kind === "competitor").sort((a, b) => a.rank - b.rank).map((m) => m.entity_id))];
      for (const id of here) others.set(id, (others.get(id) ?? 0) + 1);
      const them = opts.rival ? o.mentions.find((m) => m.entity_id === opts.rival) : undefined;
      if (them) rival += rankWeight(them.rank, them.is_passing_mention);
      return { id: o.observation_id, ai: o.provider_id, kind: kindOf(o), rivals: here };
    });
    return {
      id: q.id,
      text: q.text,
      fill: clamp(you / answers.length),
      rival: clamp(rival / answers.length),
      heard: 0,
      named,
      total: answers.length,
      others: [...others].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)),
      answers,
    };
  });
  return { branches, ais: [...ais].map(([id, label]) => ({ id, label })) };
}

/** 100 × how full the tree is: the Visibility Index, read off the branches. */
export function treeScore(model: TreeModel): number | null {
  const total = model.branches.reduce((s, q) => s + q.total, 0);
  if (total === 0) return null;
  return (100 * model.branches.reduce((s, q) => s + q.fill * q.total, 0)) / total;
}

export interface TreeCounts {
  answers: number;
  named: number;
  rivalOnly: number;
  nobody: number;
  questions: number;
  /** Questions where at least one answer names you. */
  lit: number;
}

export function treeCounts(model: TreeModel): TreeCounts {
  const c: TreeCounts = { answers: 0, named: 0, rivalOnly: 0, nobody: 0, questions: model.branches.length, lit: 0 };
  for (const s of model.branches) {
    if (s.named > 0) c.lit++;
    for (const a of s.answers) {
      c.answers++;
      if (a.kind === "you") c.named++;
      else if (a.kind === "rival") c.rivalOnly++;
      else c.nobody++;
    }
  }
  return c;
}

/** The branches that hold any of these answers (a fix's evidence, a filter). */
export function branchesFor(model: TreeModel, ids: ReadonlySet<string> | readonly string[]): Set<number> {
  const want = ids instanceof Set ? ids : new Set(ids);
  const out = new Set<number>();
  model.branches.forEach((s, i) => {
    if (s.answers.some((a) => want.has(a.id))) out.add(i);
  });
  return out;
}

const empty = (i: number, heard = 0): Branch => ({ id: `q${i}`, text: "", fill: 0, rival: 0, heard, named: 0, total: 0, others: [], answers: [] });

/** A tree that is still asleep (setup, loading, a business that was never checked). */
export function blankTree(questions = 17): TreeModel {
  return { branches: Array.from({ length: Math.max(1, questions) }, (_, i) => empty(i)), ais: [] };
}

/** A tree with a place for each thing on a list; `grown` says which have their branch already. */
export function placesTree(texts: readonly (string | null)[], grown: (i: number) => boolean): TreeModel {
  // `heard` is only a trace: enough for it not to be asleep.
  return { branches: texts.map((text, i) => ({ ...empty(i, 0.001), text: text ?? "", fill: grown(i) ? 1 : 0 })), ais: [] };
}

/**
 * While a check runs, only the share of answers that have arrived is known. Who is named is known after scoring, so no
 * branch grows before the reveal. `each` = how many answers a question will get: a light for every one.
 */
export function heardTree(questions: number, share: number, each = 0): TreeModel {
  const n = Math.max(1, questions);
  return { branches: Array.from({ length: n }, (_, i) => ({ ...empty(i, clamp(share * n - i)), total: each })), ais: [] };
}
