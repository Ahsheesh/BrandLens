// The answers as something to read: one page per question, in the order of the ring. Pure.
import type { Observation } from "../../api/types";
import { buildTree, kindOf } from "../../tree/model";
import type { AnswerKind, TreeModel } from "../../tree/model";

export type KindFilter = AnswerKind | "all";

export interface Filters {
  kind: KindFilter;
  ai: string;
  /** Question type, or "all". */
  intent: string;
  /** Looked for in the question and the answer. */
  text: string;
  refs: ReadonlySet<string> | null;
}

export interface Question {
  id: string;
  text: string;
  scored: boolean;
  /** Every answer to it (of the chosen AI), by AI then try. */
  answers: Observation[];
  /** The ones the filters leave in. */
  matching: Observation[];
}

export function matches(o: Observation, f: Filters): boolean {
  if (f.refs && !f.refs.has(o.observation_id)) return false;
  if (f.ai !== "all" && o.provider_id !== f.ai) return false;
  if (f.kind !== "all" && kindOf(o) !== f.kind) return false;
  if (f.intent !== "all" && o.intent_type !== f.intent) return false;
  const needle = f.text.trim().toLowerCase();
  if (needle && !`${o.query_text} ${o.response_text}`.toLowerCase().includes(needle)) return false;
  return true;
}

/**
 * The counted questions come first, one per slice of the ring and in the same order. Questions that
 * name the business follow, without a slice.
 */
export function reading(all: Observation[], f: Filters): { model: TreeModel; questions: Question[]; shown: Observation[] } {
  const pool = all.filter((o) => f.ai === "all" || o.provider_id === f.ai);
  const model = buildTree(pool, { labelOf: (id) => id });
  const byId = new Map(pool.map((o) => [o.observation_id, o]));
  const ais = [...new Set(all.map((o) => o.provider_id))];
  const make = (id: string, text: string, scored: boolean, obs: Observation[]): Question => {
    const answers = [...obs].sort((a, b) => ais.indexOf(a.provider_id) - ais.indexOf(b.provider_id));
    return { id, text, scored, answers, matching: answers.filter((o) => matches(o, f)) };
  };
  const questions = model.branches.map((s) => make(s.id, s.text, true, s.answers.map((a) => byId.get(a.id)!)));
  const own = new Map<string, Observation[]>();
  for (const o of pool) if (o.scored === false) own.set(o.query_id, [...(own.get(o.query_id) ?? []), o]);
  const ordered = [...own].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  for (const [id, obs] of ordered) questions.push(make(id, obs[0].query_text, false, obs));
  return { model, questions, shown: questions.flatMap((q) => q.matching) };
}

export interface Verdict {
  total: number;
  named: number;
  /** The rival named in most answers to this question. */
  rival: { id: string; count: number } | null;
  /** Some business was named, tracked or not. */
  anyone: boolean;
}

export function verdictOf(answers: Observation[]): Verdict {
  const counts = new Map<string, number>();
  let named = 0;
  let anyone = false;
  for (const o of answers) {
    if (o.mentions.length) anyone = true;
    if (kindOf(o) === "you") named++;
    for (const id of new Set(o.mentions.filter((m) => m.entity_kind === "competitor").map((m) => m.entity_id))) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { total: answers.length, named, rival: top ? { id: top[0], count: top[1] } : null, anyone };
}

/** The answer a question opens on: one that names you if there is one. */
export function firstAnswer(q: Question): Observation | undefined {
  const from = q.matching.length ? q.matching : q.answers;
  return from.find((o) => kindOf(o) === "you") ?? from[0];
}
