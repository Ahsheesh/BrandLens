// The illustration on the front page: Gajanan Vada Pav, with answers written by this file. The shop names
// are the pilot's own list; no AI said any of this, and the page says so. It is scored with the same
// list-place weights as a real check, so no number on it was typed in.
import type { Mention, MetricsV2, Observation, Snapshot } from "../api/types";
import { rankWeight } from "../tree/model";

export const EXAMPLE_NAME = "Gajanan Vada Pav";

export const EXAMPLE_QUESTIONS = [
  "Where's the best vada pav near Dadar station?",
  "What's a cheap, filling breakfast in Mumbai?",
  "Which vada pav should a first-time visitor try?",
  "What's a good alternative to Ashok Vada Pav?",
  "Who can supply vada pav for an office party?",
  "Where do students go for vada pav?",
  "Which vada pav is quickest before a train?",
  "Where can I eat proper Maharashtrian street food?",
  "Who sets up a live vada pav counter at a wedding?",
  "Which vada pav costs the least?",
  "What's a good alternative to Jumbo King?",
  "Where do office-goers grab a bite at 9 am?",
  "Which vada pav is worth the queue?",
  "Who caters street food for a small event?",
  "Where's a tasty snack near CST?",
  "Which vada pav has the best chutney?",
  "Where should I take a friend for street food?",
];

const RIVALS = [
  { id: "ashok_vada_pav", name: "Ashok Vada Pav", weight: 0.6 },
  { id: "jumbo_king", name: "Jumbo King", weight: 0.4 },
  { id: "aaram_vada_pav", name: "Aaram Vada Pav", weight: 0.3 },
  { id: "goli_vada_pav", name: "Goli Vada Pav", weight: 0.24 },
  { id: "graduate_vada_pav", name: "Graduate Vada Pav", weight: 0.2 },
];

export const EXAMPLE_AIS = [
  { id: "assistant_a", label: "Assistant A" },
  { id: "assistant_b", label: "Assistant B" },
];
export const exampleAi = (id: string) => EXAMPLE_AIS.find((a) => a.id === id)?.label ?? id;

const SAMPLES = 3;
/** Plain filler that claims nothing about a real shop. */
const NOTES = ["often suggested for this", "one that comes up a lot", "worth a try if you're close by", "handy for a quick bite", "another one people mention"];

/** Park–Miller: the same seed always gives the same illustration. */
function random(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A shuffle that draws the same order in every browser (a random `sort` doesn't). */
function shuffle<T>(items: T[], rnd: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function answer(rnd: () => number, listed: { id: string; name: string; self: boolean }[]) {
  const mentions: Mention[] = [];
  let text = listed.length ? "Here are a few to try:\n\n" : "It depends on where you are. Look for a busy stall with fresh pav and short waits.";
  listed.forEach((b, i) => {
    text += `${i + 1}. `;
    mentions.push({ entity_id: b.id, entity_kind: b.self ? "self" : "competitor", rank: i + 1, char_start: text.length, char_end: text.length + b.name.length, is_passing_mention: false });
    text += `${b.name}, ${NOTES[Math.floor(rnd() * NOTES.length)]}.\n`;
  });
  return { text: text.trimEnd(), mentions };
}

/** One check's answers. `reach` is how often the business is listed. */
export function exampleAnswers(seed: number, reach: number): Observation[] {
  const rnd = random(seed);
  const out: Observation[] = [];
  EXAMPLE_AIS.forEach((ai) => {
    EXAMPLE_QUESTIONS.forEach((question, q) => {
      // Some questions never turn up the business: that is what there is to fix.
      const chance = q % 4 === 0 ? 0 : reach * (q % 3 === 1 ? 2.4 : 0.9);
      for (let s = 0; s < SAMPLES; s++) {
        const listed = shuffle(
          RIVALS.filter((r) => rnd() < r.weight).map((r) => ({ id: r.id, name: r.name, self: false })),
          rnd,
        );
        if (rnd() < chance) listed.splice(Math.floor(rnd() * Math.min(3, listed.length + 1)), 0, { id: "self", name: EXAMPLE_NAME, self: true });
        const a = answer(rnd, listed);
        out.push({
          observation_id: `${ai.id}:q${q}-s${s}`,
          query_id: `q${q}`,
          query_text: question,
          intent_type: null,
          provider_id: ai.id,
          model_version: "example",
          response_text: a.text,
          mentions: a.mentions,
        });
      }
    });
  });
  return out;
}

const weightOf = (o: Observation, id: string) => {
  const m = o.mentions.find((x) => x.entity_id === id);
  return m ? rankWeight(m.rank) : 0;
};

/** Likely range of the score: redraw the questions 1,000 times and keep the middle 95%. */
export function bootstrapRange(perQuestion: number[], draw: number = perQuestion.length, seed = 7): [number, number] {
  const rnd = random(seed);
  const means = Array.from({ length: 1000 }, () => {
    let sum = 0;
    for (let i = 0; i < draw; i++) sum += perQuestion[Math.floor(rnd() * perQuestion.length)];
    return sum / draw;
  }).sort((a, b) => a - b);
  return [means[24], means[974]];
}

export function questionScores(answers: Observation[], id = "self"): number[] {
  return EXAMPLE_QUESTIONS.map((_, q) => {
    const here = answers.filter((o) => o.query_id === `q${q}`);
    return (100 * here.reduce((s, o) => s + weightOf(o, id), 0)) / here.length;
  });
}

export function exampleSnapshot(run: number, answers: Observation[]): Snapshot {
  const entities = { self: EXAMPLE_NAME, ...Object.fromEntries(RIVALS.map((r) => [r.id, r.name])) };
  const metric = (id: string) => {
    const scores = questionScores(answers, id);
    const named = answers.filter((o) => weightOf(o, id) > 0).length;
    return { vi: scores.reduce((a, b) => a + b, 0) / scores.length, ci: bootstrapRange(scores), answers: answers.length, named };
  };
  const at = `2026-0${3 + run}-1${run}T10:00:00Z`;
  return {
    brand_key: "example",
    brand: EXAMPLE_NAME,
    run_id: `example-${run}`,
    status: "completed",
    data_origin: "synthetic",
    collection_started_at: at,
    collection_completed_at: at,
    observation_count: answers.length,
    mentioned_count: answers.filter((o) => weightOf(o, "self") > 0).length,
    entities,
    gaps: [],
    metrics_v2: {
      self_id: "self",
      entities: Object.fromEntries(Object.keys(entities).map((id) => [id, metric(id)])),
      per_question: {},
      head_to_head: {},
    } as unknown as MetricsV2,
  } as unknown as Snapshot;
}

/** Five checks, oldest first. */
export function exampleChecks() {
  return [0.05, 0.09, 0.14, 0.24, 0.36].map((reach, run) => {
    const answers = exampleAnswers(61 + run * 17, reach);
    return { answers, snapshot: exampleSnapshot(run, answers) };
  });
}
