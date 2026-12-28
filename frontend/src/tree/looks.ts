// From what a check found to what the tree looks like. The same for the flat drawing and the 3D one.
import { lightSeats } from "./plant";
import type { LightSeat } from "./plant";
import type { Branch, BranchAnswer, TreeModel } from "./model";
import type { BranchLook, LightLook, Pose } from "./stage";

/** How a tree is held, by the kind of page it stands on. */
export const POSES = {
  /** Beside a sheet of words. */
  beside: { yaw: 0.24, pitch: 0.05, roll: 0 },
  /** On the right of the words. */
  opposite: { yaw: -0.24, pitch: 0.05, roll: 0 },
  /** In the middle of things. */
  middle: { yaw: 0, pitch: 0.05, roll: 0 },
  /** On a card. */
  card: { yaw: -0.2, pitch: 0.06, roll: 0 },
  /** Looking up into the crown. */
  close: { yaw: 0.12, pitch: -0.12, roll: 0 },
} satisfies Record<string, Pose>;

/** How far light climbs a branch that is `fill` full: straight on, with a little to begin with so that one answer shows. */
export const climb = (fill: number) => (fill > 0 ? 0.07 + 0.93 * Math.min(1, fill) : 0);

export interface LookOptions {
  /** The branch being looked at. */
  chosen?: number | null;
  /** Branches to bring forward while the rest step back. */
  highlight?: ReadonlySet<number> | null;
  /** Light runs along what is still dark of the highlighted branches. */
  outline?: boolean;
  /** Fill your gaps with this much of a rival's light. */
  withRival?: boolean;
  /** Branches that have withered: these questions are switched off. */
  shed?: ReadonlySet<number> | null;
  /** Branches that could still light up, shown without bringing them forward. */
  hoped?: ReadonlySet<number> | null;
  /** Every leaf open and in the colour of its answer: yours, a rival's, nobody's. */
  counted?: boolean;
}

export function branchLooks(branches: readonly Branch[], { chosen = null, highlight = null, outline = false, withRival = false, shed = null, hoped = null, counted = false }: LookOptions = {}): BranchLook[] {
  const talking = chosen !== null || !!highlight?.size;
  return branches.map((b, i) => {
    const near = i === chosen || (chosen === null && !!highlight?.has(i));
    if (counted && b.total) return { lit: b.named / b.total, cold: b.answers.filter((a) => a.kind === "rival").length / b.total, whose: 0, focus: near ? 1 : talking ? -0.24 : 0, shed: 0, hope: 0, heard: 0 };
    const theirs = withRival && b.fill === 0 && b.rival > 0;
    const lit = climb(theirs ? b.rival : b.fill);
    const gone = !!shed?.has(i);
    const open = i === chosen || (outline && !!highlight?.has(i)) || !!hoped?.has(i);
    return { lit: gone ? 0 : lit, whose: theirs ? 1 : 0, focus: near ? 1 : talking ? -0.24 : 0, shed: gone ? 1.6 : 0, hope: open && !gone && !theirs && b.fill < 1 ? 1 : 0, heard: b.answers.length ? 0 : b.heard };
  });
}

/** How many lights a branch carries: its answers, or a handful while there are none yet. */
const heads = (b: Branch, blank: number) => (b.total ? b.answers.length || b.total : blank);

const kept = new Map<string, LightSeat[]>();
/** The same counts always give the same seats, so a tree that changes page isn't grown again. */
export function seatsOf(branches: readonly Branch[]): LightSeat[] {
  return seatsFor(branches.map((b) => heads(b, branches.length > 30 ? 3 : 5)));
}
export function seatsFor(counts: readonly number[]): LightSeat[] {
  const key = counts.join();
  let seats = kept.get(key);
  if (!seats) {
    seats = lightSeats(counts);
    if (kept.size > 40) kept.clear();
    kept.set(key, seats);
  }
  return seats;
}

const sorted = new WeakMap<Branch, BranchAnswer[]>();
/** A branch's answers from the trunk outwards: the ones that say your name first, where the light is. */
export function answersOf(branch: Branch): BranchAnswer[] {
  let list = sorted.get(branch);
  if (!list) sorted.set(branch, (list = [...branch.answers].sort((a, b) => Number(b.kind === "you") - Number(a.kind === "you"))));
  return list;
}

/** Glowing gold: that answer says your name. Dark: it doesn't. Pale green: it is in, but not read yet. */
export function lightLooks(branches: readonly Branch[], seats: readonly LightSeat[]): LightLook[] {
  const each = new Map<number, number>();
  for (const s of seats) each.set(s.of, (each.get(s.of) ?? 0) + 1);
  return seats.map((s) => {
    const b = branches[s.of];
    if (b.heard > 0 && !b.answers.length) return { on: s.nth < Math.round(b.heard * each.get(s.of)!) ? 1 : 0, you: 0 };
    return answersOf(b)[s.nth]?.kind === "you" ? { on: 1, you: 1 } : { on: 0, you: 0 };
  });
}

/** A small picture has no room for every question, so neighbours share a branch: as lit as they are on average. */
export function fewer(branches: readonly BranchLook[], most: number): readonly BranchLook[] {
  const n = branches.length;
  if (n <= most) return branches;
  return Array.from({ length: most }, (_, i) => {
    const of = branches.slice(Math.round((i * n) / most), Math.round(((i + 1) * n) / most));
    const mean = (what: (b: BranchLook) => number) => of.reduce((sum, b) => sum + what(b), 0) / of.length;
    const lit = mean((b) => b.lit);
    return {
      lit,
      whose: of.some((b) => b.whose === 1 && b.lit > 0) ? 1 : 0,
      focus: Math.max(...of.map((b) => b.focus)),
      shed: of.every((b) => b.shed > 0) ? of[0].shed : 0,
      hope: Math.max(...of.map((b) => b.hope)),
      heard: mean((b) => b.heard),
    };
  });
}

/** Nobody has asked AI about this business yet: its tree is there, but asleep. */
export const isAsleep = (model: TreeModel) => model.branches.every((b) => b.total === 0 && b.heard === 0);
