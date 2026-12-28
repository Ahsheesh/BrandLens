import { describe, expect, it } from "vitest";
import type { Mention, Observation } from "../../api/types";
import { firstAnswer, reading, verdictOf } from "./model";
import type { Filters } from "./model";

const mention = (entity_kind: Mention["entity_kind"]): Mention => ({ entity_id: entity_kind, entity_kind, rank: 1, char_start: 0, char_end: 1, is_passing_mention: false });
const obs = (id: string, q: string, ai: string, kinds: Mention["entity_kind"][], scored = true): Observation => ({
  observation_id: id,
  query_id: q,
  query_text: `Question ${q}`,
  intent_type: null,
  provider_id: ai,
  model_version: "m",
  response_text: "x",
  mentions: kinds.map(mention),
  scored,
});

const all = [obs("a", "q10", "gemini", ["self"]), obs("b", "q2", "groq", ["competitor"]), obs("c", "q2", "gemini", []), obs("d", "q2", "groq", ["competitor", "self"]), obs("e", "p0", "groq", ["self"], false)];
const none: Filters = { kind: "all", ai: "all", intent: "all", text: "", refs: null };
const ids = (list: Observation[]) => list.map((o) => o.observation_id);

describe("reading the answers", () => {
  it("has a page per question, the ones naming you last and off the ring", () => {
    const r = reading(all, none);
    expect(r.questions.map((q) => q.id)).toEqual(["q2", "q10", "p0"]);
    expect(r.model.branches).toHaveLength(2);
    expect(ids(r.questions[0].answers)).toEqual(["c", "b", "d"]);
  });

  it("filters by kind, AI, text and evidence without losing the rest of the question", () => {
    expect(ids(reading(all, { ...none, kind: "rival" }).shown)).toEqual(["b"]);
    expect(ids(reading(all, { ...none, ai: "gemini" }).shown)).toEqual(["c", "a"]);
    expect(ids(reading(all, { ...none, text: "question q10" }).shown)).toEqual(["a"]);
    const scoped = reading(all, { ...none, refs: new Set(["d"]) });
    expect(ids(scoped.shown)).toEqual(["d"]);
    expect(scoped.questions[0].answers).toHaveLength(3);
  });

  it("gives the verdict and opens on an answer that names you", () => {
    const q = reading(all, none).questions[0];
    expect(verdictOf(q.answers)).toEqual({ total: 3, named: 1, rival: { id: "competitor", count: 2 }, anyone: true });
    expect(firstAnswer(q)!.observation_id).toBe("d");
  });
});
