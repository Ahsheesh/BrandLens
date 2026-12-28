// Where the front page's plant is and what it looks like, for any scroll position. Pure, so it can be tested without a
// browser: the page measures its chapters, and this turns "how far down" into a picture.
import { climb } from "../../tree/looks";
import { ageOf, FOOT, FULL, standing, tallOf } from "../../tree/plant";
import type { Paper, Pose, Spot } from "../../tree/stage";

export const CHAPTERS = ["top", "ask", "many", "rivals", "roots", "fix", "again", "end"] as const;
export type ChapterId = (typeof CHAPTERS)[number];

export const PAPERS: Record<ChapterId, Paper> = { top: "forest", ask: "slate", many: "coal", rivals: "coal", roots: "umber", fix: "moss", again: "umber", end: "night" };

/** How far the plant has grown in each chapter: small at first, and at the end the tree the fireflies came for. */
export const AGES: Record<ChapterId, number> = { top: 0.3, ask: 0.32, many: 0.36, rivals: 0.36, roots: 0.38, fix: 0.4, again: 0.31, end: 1 };

/** How it is held in each chapter: it turns a little on its stem as you read on. */
export const HOLDS: Record<ChapterId, Pose> = {
  top: { yaw: -0.18, pitch: 0.07, roll: 0 },
  ask: { yaw: -0.42, pitch: 0.1, roll: 0 },
  many: { yaw: 0.5, pitch: 0.08, roll: 0 },
  rivals: { yaw: 0.2, pitch: 0.06, roll: 0 },
  roots: { yaw: -0.2, pitch: 0.05, roll: 0 },
  fix: { yaw: -0.5, pitch: 0.08, roll: 0 },
  again: { yaw: 0.2, pitch: 0.05, roll: 0 },
  end: { yaw: -0.12, pitch: 0.02, roll: 0 },
};

/** A chapter as measured: where it starts on the page, how tall it is, and where its plant stands. */
export interface Mark {
  top: number;
  height: number;
  /** `x` and `y`: where the stem comes out of the ground. `size`: how tall a plant of the chapter's own age is. */
  spot: Spot;
}
export type Marks = Partial<Record<ChapterId, Mark>>;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface Where {
  id: ChapterId;
  next: ChapterId;
  /** 0–1: how far this chapter has played while it stands still. */
  played: number;
  /** 0–1: how far the page has moved on to the next one. */
  turning: number;
}

export function whereAt(marks: Marks, vh: number, scroll: number): Where {
  let i = 0;
  for (let k = 0; k < CHAPTERS.length; k++) if (marks[CHAPTERS[k]] && scroll >= marks[CHAPTERS[k]]!.top - 1) i = k;
  const id = CHAPTERS[i];
  const next = CHAPTERS[Math.min(i + 1, CHAPTERS.length - 1)];
  const mark = marks[id];
  if (!mark) return { id, next, played: 0, turning: 0 };
  const still = Math.max(1, mark.height - vh);
  const turn = next === id ? 0 : clamp((scroll - mark.top - still) / vh);
  return { id, next, played: clamp((scroll - mark.top) / still), turning: turn };
}

/** The chapter whose paper is on the wall. */
export const chapterOf = (w: Where): ChapterId => (w.turning > 0.5 ? w.next : w.id);

/** The chapter whose words can be read. Between two of them there is a moment with only the plant. */
export const wordsAt = (w: Where): ChapterId | null => (w.turning < 0.13 ? w.id : w.turning > 0.6 ? w.next : null);

/** Mixes something of this chapter with the same thing of the next, as far as the page has turned. */
function between(w: Where, of: (id: ChapterId) => number, sizes = false): number {
  const a = of(w.id);
  const b = of(w.next);
  if (w.turning === 0 || a === b) return a;
  const k = smooth(0.06, 0.94, w.turning);
  // Sizes are mixed by proportion, or coming closer would happen all at the end.
  return sizes ? a * (b / a) ** k : mix(a, b, k);
}

/** The age a chapter's plant is measured at. "Again" is measured at its last check, so that the earlier ones stand lower. */
export const measuredAt = (id: ChapterId, scores: readonly number[]) => (id === "again" ? ageOf(scores[scores.length - 1]) : AGES[id]);

/** Which of `total` checks the "again" chapter is showing. */
export const checkAt = (played: number, total: number) => Math.min(total - 1, Math.floor(clamp((played - 0.05) / 0.8) * total * 0.999));

/** How old it is. In "again" it is as old as the check being shown has earned; at the end it grows up. */
export function ageAt(w: Where, scores: readonly number[]): number {
  const own = (id: ChapterId, played: number) => {
    if (id === "again") return ageOf(scores[checkAt(played, scores.length)]);
    return id === "end" ? mix(0.62, 1, smooth(0, 0.72, played)) : AGES[id];
  };
  return mix(own(w.id, w.played), own(w.next, 0), smooth(0.04, 0.96, w.turning));
}

/** The square the engine draws the plant in, so that its stem comes out of the ground at the right place. */
export function boxAt(marks: Marks, w: Where, scores: readonly number[]): Spot | null {
  const box = (id: ChapterId) => {
    const spot = marks[id]?.spot;
    return spot ? standing(spot, measuredAt(id, scores)) : null;
  };
  const a = box(w.id);
  const b = box(w.next);
  if (!a || !b || w.turning === 0) return a;
  const of = (id: ChapterId) => (id === w.id ? a : b);
  return { x: between(w, (id) => of(id).x), y: between(w, (id) => of(id).y), size: between(w, (id) => of(id).size, true) };
}

/** At the very end it stands on the top edge of the page's foot, as big as the room above it allows. */
export function standOn(box: Spot, edge: number, roof: number): Spot {
  const floor = box.y + (FOOT - 0.5) * box.size;
  if (edge >= floor) return box;
  const size = Math.min(box.size, Math.max(140, ((edge - roof) * 2 * FULL) / tallOf(1)));
  return { x: box.x, y: edge - (FOOT - 0.5) * size, size };
}

export function holdAt(w: Where): Pose {
  return { yaw: between(w, (id) => HOLDS[id].yaw), pitch: between(w, (id) => HOLDS[id].pitch), roll: between(w, (id) => HOLDS[id].roll) };
}

export interface StoryBranch {
  /** 1: all its leaves are open. 0: the light is out and they are shut. */
  lit: number;
  hope: number;
}

/** How far into "ask" its answer has turned out not to name you. */
export const LEFT_OUT = 0.74;

/**
 * The branches. The plant starts in full leaf. Then the answers are read, and the leaves of every answer that doesn't name
 * you shut; what is still open is what each question has earned. Only the very end shows what everyone is here for.
 */
export function branchesAt(w: Where, checks: readonly (readonly number[])[], total: number): StoryBranch[] {
  const last = checks[checks.length - 1];
  return last.map((fill, i) => {
    const earned = climb(fill);
    if (w.id === "top") return { lit: 1, hope: 0 };
    if (w.id === "ask") return { lit: i === 0 && w.played > LEFT_OUT ? 0 : 1, hope: 0 };
    if (w.id === "many") return { lit: i === 0 ? 0 : mix(1, earned, clamp((readAt(w, total) / total) * 1.12 - 0.12 * ((i * 0.618) % 1))), hope: 0 };
    if (w.id === "end") return { lit: mix(0.5 + 0.5 * earned, 1, smooth(0, 0.5, w.played)), hope: 0 };
    if (w.id === "again") return { lit: mix(climb(checks[checkAt(w.played, checks.length)][i]), 0.5 + 0.5 * earned, smooth(0.25, 0.95, w.turning)), hope: 0 };
    const hope = fill ? 0 : w.id === "fix" ? 1 - smooth(0.2, 0.6, w.turning) : w.next === "fix" ? smooth(0.5, 0.9, w.turning) : 0;
    return { lit: w.next === "again" ? mix(earned, climb(checks[0][i]), smooth(0.35, 0.8, w.turning)) : earned, hope };
  });
}

/** How many of `total` answers have come in. None before "many", all of them after it. */
export function readAt(w: Where, total: number): number {
  if (w.id === "top" || w.id === "ask") return 0;
  return w.id === "many" ? total * clamp((w.played - 0.08) / 0.74) : total;
}
