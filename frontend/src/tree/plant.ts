// The plant's shape, at any age from a seed (0) to a full-grown tree (1). Pure: no three.js, no page.
//
// Every question is one limb, without a joint anywhere: it starts at a root tip, swells where it reaches the foot, runs up
// the trunk against all the others, and leaves it for a spray of leaves of its own. While the plant is small its leaves sit
// along the limb itself. As it grows, twigs come out of it and the leaves move onto them.

export type Vec = readonly [number, number, number];

/** Half the side of the square it is drawn in, and the ground inside it. */
export const FULL = 2.36;
export const GROUND = -1.5;
/** The same ground, as a share of the square from the top. */
export const FOOT = (FULL - GROUND) / (2 * FULL);

/** Points along one thread: root tip to foot, foot to fork, along the bough, along the twig. */
export const ROOT = 12;
const STEM = 15;
const BOUGH = 9;
const TWIG = 8;
export const POINTS = ROOT + STEM + BOUGH + TWIG;
/** A twig has no stem of its own: it comes out of its limb here. */
export const FORK = ROOT + STEM;

/** 2π over the golden ratio squared: the turn between one leaf and the next, which packs sunflowers too. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export const seeded = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const ease = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Math.hypot takes far too long where this runs thousands of times a frame. */
const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

export interface Thread {
  /** The question it belongs to, and which of its threads it is. The first is the limb; the others are its rootlets and twigs. */
  of: number;
  nth: number;
  /** Where along the bough it leaves for its own twig. */
  split: number;
  /** Which way the twig goes from there: around the bough, how wide, how long. */
  around: number;
  wide: number;
  long: number;
  /** Where along the root its rootlet comes out. */
  rootSplit: number;
  seed: number;
}

export interface LeafSeat {
  of: number;
  /** The thread whose twig it grows on, once there are twigs, and how far along it, 0–1. */
  thread: number;
  at: number;
  /** 0–1 from the stem outwards: the order in which a branch's leaves open. */
  rank: number;
  /** Its place along the small plant's branch, 0–1, or -1 for a leaf that only comes as the plant grows. */
  first: number;
  /** Which way round its branch it points. */
  turn: number;
  seed: number;
}

/** The parts that never change while it grows. */
export interface Plant {
  n: number;
  /** Threads per question. */
  many: number;
  threads: readonly Thread[];
  leaves: readonly LeafSeat[];
}

export function growPlant(n: number, fine: boolean): Plant {
  const count = Math.max(1, n);
  const many = Math.max(2, Math.min(8, Math.round((fine ? 132 : 72) / count)));
  const each = Math.max(3, Math.min(9, Math.round((fine ? 1000 : 430) / (count * many))));
  /** Leaves per branch while it is small: about four hundred on the whole plant, so that it is a bush from the start. */
  const early = Math.min(many * each, Math.max(9, Math.round(470 / count)));
  const threads: Thread[] = [];
  const leaves: LeafSeat[] = [];
  for (let of = 0; of < count; of++) {
    const mine: { thread: number; at: number; key: number }[] = [];
    for (let nth = 0; nth < many; nth++) {
      const seed = of * 31 + nth * 7.3;
      const split = nth === 0 ? 1 : 0.24 + (0.7 * (nth - 0.5 + 0.5 * seeded(seed))) / Math.max(1, many - 1);
      const thread = threads.length;
      threads.push({
        of,
        nth,
        split,
        around: nth * GOLDEN + 6 * seeded(seed + 1),
        wide: 0.55 + 0.4 * seeded(seed + 2),
        long: (0.5 + 0.34 * seeded(seed + 3)) * (1.12 - 0.42 * split),
        rootSplit: 0.26 + 0.4 * seeded(seed + 4),
        seed,
      });
      for (let k = 0; k < each; k++) {
        const at = 0.12 + (0.88 * (k + 0.6)) / each;
        mine.push({ thread, at, key: 0.8 * split + 0.2 * at });
      }
    }
    mine.sort((a, b) => a.key - b.key);
    let young = 0;
    mine.forEach(({ thread, at }, i) => {
      const here = Math.floor(((i + 1) * early) / mine.length) > Math.floor((i * early) / mine.length);
      const k = here ? young++ : i + 100;
      leaves.push({ of, thread, at, rank: (i + 0.5) / mine.length, first: here ? (k + 0.5) / early : -1, turn: k * GOLDEN + of, seed: seeded(of * 31 + k * 3.1 + 5) });
    });
  }
  return { n: count, many, threads, leaves };
}

const kept = new Map<string, Plant>();
/** The same number of questions always gives the same plant. */
export function plantOf(n: number, fine = false): Plant {
  const key = `${n}/${fine}`;
  let plant = kept.get(key);
  if (!plant) kept.set(key, (plant = growPlant(n, fine)));
  return plant;
}

/** How far a plant with this score has grown: 0 is a small one with everything still to come, 100 a full-grown tree. */
export const ageOf = (score: number) => 0.27 + 0.73 * clamp(score / 100) ** 0.82;

/** How high it stands and how deep its roots go, at any age: near enough to give it room on a page. */
export const tallOf = (age: number) => 0.1 + 3.8 * age;
export const deepOf = (age: number) => 0.3 + 0.95 * age ** 0.7;

/** The square to draw it in so that it stands on `y` and a plant of this age is `size` tall. */
export function standing<T extends { x: number; y: number; size: number }>(foot: T, age: number): T {
  const size = (foot.size * 2 * FULL) / tallOf(age);
  return { ...foot, size, y: foot.y - (FOOT - 0.5) * size };
}

/** The square to draw it in so that the plant itself, roots and all, fills `spot`. */
export function fitting<T extends { x: number; y: number; size: number }>(spot: T, age: number): T {
  const tall = tallOf(age);
  const deep = deepOf(age);
  const size = (spot.size * 2 * FULL) / (tall + deep);
  // The middle of the plant goes to the middle of the spot.
  return { ...spot, size, y: spot.y + ((GROUND + (tall - deep) / 2) / (2 * FULL)) * size };
}

/** Everything about a plant of one age that a drawing needs. Written over again as it grows. */
export interface Shape {
  /** Per point of every thread: x, y, z, thickness. */
  node: Float32Array;
  /** Per point: a direction square to the thread, and how far along the thread it is. */
  turn: Float32Array;
  /** Per leaf: where it starts and how long it is / which way it grows and how much it hangs / which way it faces and how folded it is. */
  spot: Float32Array;
  way: Float32Array;
  face: Float32Array;
  /** Per leaf: which way its twig runs. It lies along it when it is shut. */
  axis: Float32Array;
  /** Per question: the end of its branch. */
  tip: Float32Array;
  age: number;
  fan: number;
  /** How high it stands above the ground. */
  top: number;
}

export const shapeFor = (p: Plant): Shape => ({
  node: new Float32Array(p.threads.length * POINTS * 4),
  turn: new Float32Array(p.threads.length * POINTS * 4),
  spot: new Float32Array(p.leaves.length * 4),
  way: new Float32Array(p.leaves.length * 4),
  face: new Float32Array(p.leaves.length * 4),
  axis: new Float32Array(p.leaves.length * 4),
  tip: new Float32Array(p.n * 3),
  age: -1,
  fan: 0,
  top: 1,
});

/** 0: the leaves sit on the branches. 1: every branch has all its twigs. */
export const boughing = (age: number) => ease(0.33, 1, age) ** 1.12;

/** The middle of the stem at `h` of its length: a slow double curve, never a pole. */
function stemAt(h: number, length: number, grown: number, out: number[]) {
  const y = h * length;
  out[0] = mix(0.075, 0.16, grown) * Math.sin(y * 2.3 + 0.35) - mix(0.026, 0.055, grown) - 0.02 * y;
  out[1] = GROUND + y;
  out[2] = mix(0.04, 0.09, grown) * Math.sin(y * 1.9 + 2.1) - mix(0.035, 0.078, grown);
}

/** Which way a question's branch points, seen from above. */
export const aroundOf = (of: number) => of * GOLDEN + 0.35;

/** How far up the stem a question's branch leaves it. */
const leavesAt = (x: number, grown: number) => mix(0.34 + 0.66 * x, 0.43 + 0.57 * x ** 0.92, grown);

/** The shortest way round from one angle to another. */
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** How far the trunk turns between the ground and the place where a limb leaves it. */
const TWIST = 1.15;

/** What stays the same for every plant with this many questions. */
interface Ring {
  /** Where round the foot each limb arrives: in the order in which their branches point, spread out evenly. */
  foot: number[];
  /** 0–1: how large its root is. Every third one round the foot is a big one. */
  big: number[];
  /** Seats in a crown that is spread out flat: as even as the seeds of a sunflower, the lowest first. */
  fan: { x: number; y: number; z: number }[];
}
const rings = new Map<number, Ring>();
function ringOf(n: number): Ring {
  let ring = rings.get(n);
  if (!ring) {
    const order = Array.from({ length: n }, (_, of) => ({ of, a: wrap(aroundOf(of)) })).sort((a, b) => a.a - b.a);
    const step = (2 * Math.PI) / n;
    const lean = order.reduce((sum, { a }, k) => sum + a - k * step, 0) / n;
    ring = { foot: [], big: [], fan: [] };
    order.forEach(({ of }, k) => {
      ring!.foot[of] = k * step + lean;
      ring!.big[of] = k % 3 === 0 ? 0.8 + 0.2 * seeded(of + 11) : 0.45 * seeded(of * 3 + 5);
    });
    ring.fan = Array.from({ length: n }, (_, k) => {
      const r = Math.sqrt((k + 0.5) / n);
      const x = r * Math.cos(k * GOLDEN + 1.1);
      const y = r * Math.sin(k * GOLDEN + 1.1);
      // Hollow underneath, where the trunk comes in.
      return { x, y: y < 0 ? y * (0.25 + 0.6 * Math.abs(x)) : y, z: 1 - r * r };
    }).sort((a, b) => a.y - b.y);
    rings.set(n, ring);
  }
  return ring;
}

const A = [0, 0, 0];
const B = [0, 0, 0];

/** The bough of one question: a curve from the stem to its leaf, and one day to the edge of the crown. */
interface Bough {
  p: number[];
  c1: number[];
  c2: number[];
  end: number[];
  /** Square to the plane it mostly lies in. */
  flat: number[];
  /** Which way it points, seen from above. */
  around: number;
}
const boughs: Bough[] = [];
const boughFor = (i: number): Bough => (boughs[i] ??= { p: [0, 0, 0], c1: [0, 0, 0], c2: [0, 0, 0], end: [0, 0, 0], flat: [0, 0, 1], around: 0 });

function curveAt(b: Bough, u: number, out: number[]) {
  const v = 1 - u;
  const w0 = v * v * v;
  const w1 = 3 * v * v * u;
  const w2 = 3 * v * u * u;
  const w3 = u * u * u;
  for (let k = 0; k < 3; k++) out[k] = b.p[k] * w0 + b.c1[k] * w1 + b.c2[k] * w2 + b.end[k] * w3;
}

/**
 * Works out the whole plant at one age. A few thousand points, well under a millisecond. `fan` (0–1) lays it out like a plate
 * in a book of plants: the crown spread towards you, so that no question's leaves hide another's, and the roots short.
 */
export function grow(plant: Plant, age: number, s: Shape, fan = 0): Shape {
  const { n, many, threads, leaves } = plant;
  const { node, turn } = s;
  const ring = ringOf(n);
  const crown = boughing(age);
  const tall = tallOf(age);
  const length = tall * mix(0.5, 0.53, crown);
  /** More questions than the example's seventeen share the same room. */
  const crowd = Math.min(1.12, (17 / n) ** 0.42);
  /** Half the trunk's width where all the limbs are in it, one limb's share of it, and how thick that makes the limb. */
  const girth = tall * mix(0.036, 0.042, crown) * Math.min(1, 0.4 + age * 2.4);
  const share = girth / Math.sqrt(n);
  const limb = share * 1.2;
  /** A twig. */
  const thin = mix(0.0068, 0.0088, crown) * Math.min(1.25, (17 / n) ** 0.3) * Math.min(1, 0.35 + age * 3.2);
  /** How many of a question's threads are awake: its limb alone in a small plant. */
  const awake = 1 + (many - 1) * ease(0.36, 0.8, age);

  for (let of = 0; of < n; of++) {
    const x = n > 1 ? of / (n - 1) : 1;
    const b = boughFor(of);
    const around = aroundOf(of);
    const j = (k: number) => seeded(of * 17 + k) - 0.5;
    const height = leavesAt(x, crown);
    stemAt(height, length, crown, A);
    const cx = Math.cos(around);
    const cz = Math.sin(around);
    for (let k = 0; k < 3; k++) b.p[k] = A[k];

    // Its share of a dome: the first questions lowest and widest, the last one at the top, evenly over it.
    const up = Math.min(0.995, mix(-0.6, -0.05, crown) + mix(1.59, 1.04, crown) * x ** mix(0.72, 1, crown) + mix(0.05, 0.1, crown) * j(2));
    const flat = Math.sqrt(1 - up * up);
    const reach = mix(0.95, 0.9, crown) + mix(0.1, 0.2, crown) * seeded(of + 41);
    b.end[0] = tall * (0.015 + mix(0.38, 0.518, crown) * flat * cx * reach);
    b.end[1] = GROUND + tall * (mix(0.6, 0.544, crown) + mix(0.3, 0.364, crown) * up * (0.94 + 0.12 * seeded(of + 57)));
    b.end[2] = tall * mix(0.36, 0.364, crown) * flat * cz * reach;
    b.around = around;
    if (fan > 0) {
      const seat = ring.fan[of];
      const wide = tall * mix(0.62, 0.6, crown) * seat.x;
      const deep = tall * (0.04 + 0.16 * seat.z);
      b.end[0] = mix(b.end[0], A[0] + wide, fan);
      b.end[1] = mix(b.end[1], GROUND + tall * (0.63 + 0.36 * seat.y), fan);
      b.end[2] = mix(b.end[2], deep, fan);
      b.around = around + wrap(Math.atan2(deep, wide) - around) * fan;
    }
    const dx = b.end[0] - A[0];
    const dy = b.end[1] - A[1];
    const dz = b.end[2] - A[2];
    const far = len(dx, dy, dz);
    // It leaves along the stem, swings out, and turns up again at the end: always towards the light.
    const bow = mix(0.12, 0.3, crown) * far;
    b.c1[0] = A[0] + dx * 0.26 + bow * 0.4 * j(3);
    b.c1[1] = A[1] + dy * 0.24 + bow * mix(0.7, 0.5, crown) * (1 - 0.6 * x);
    b.c1[2] = A[2] + dz * 0.26 + bow * 0.4 * j(4);
    b.c2[0] = A[0] + dx * 0.74 + bow * 0.5 * j(5);
    b.c2[1] = A[1] + dy * 0.62 - bow * mix(-0.1, 0.3, crown) * (1 - 0.7 * x) + bow * 0.4 * j(6);
    b.c2[2] = A[2] + dz * 0.74 + bow * 0.5 * j(7);
    b.flat[0] = -Math.sin(b.around);
    b.flat[1] = 0;
    b.flat[2] = Math.cos(b.around);
  }

  stemAt(0, length, crown, B);
  const footX = B[0];
  const footZ = B[2];
  let at = 0;
  for (let t = 0; t < threads.length; t++) {
    const thread = threads[t];
    const { of, nth } = thread;
    const b = boughs[of];
    const x = n > 1 ? of / (n - 1) : 1;
    const around = aroundOf(of);
    const height = leavesAt(x, crown);
    /** How awake this thread is: the limb always, its twigs as the plant grows. */
    const mine = nth === 0 ? 1 : clamp(awake - nth);
    const first = at;
    /** Limbs that leave the trunk last run in its middle. */
    const place = Math.sqrt(n - 1 - of + 0.35) * share;

    // ---- the foot: the trunk spreads out, and every limb goes on into the ground as a root ----
    const big = ring.big[of];
    const foot = girth * (0.8 + 0.5 * big);
    const away = ring.foot[of] - TWIST;
    const go = Math.min(1, age * 5);
    const start = place + 1.25 * foot;
    // Under a crown that is spread out they stay short and run along the ground: there are words below.
    const spread = tall * mix(mix(0.2, 0.5, big), mix(0.09, 0.24, big), fan) * (0.85 + 0.3 * seeded(of * 3 + 8)) * go;
    const deep = Math.min(deepOf(age) * 0.92, tall * mix(0.22, 0.3, crown) * (0.55 + 0.7 * seeded(of * 5 + 8))) * go * mix(1, 0.13, fan);
    const reach = len(spread, deep, 0) * 0.38;
    const dive = mix(0.95, 0.5, big) * mix(1, 0.4, fan);
    const r1 = start + 0.88 * reach;
    const y1 = -0.47 * reach * mix(1, 0.45, fan);
    const r2 = start + spread - Math.cos(dive) * reach;
    const y2 = -deep + Math.sin(dive) * reach;
    /** Along its root, 0 at the foot to 1 at the tip. */
    const rootAt = (u: number, out: number[]) => {
      const v = 1 - u;
      const w0 = v * v * v;
      const w1 = 3 * v * v * u;
      const w2 = 3 * v * u * u;
      const w3 = u * u * u;
      const r = w0 * start + w1 * r1 + w2 * r2 + w3 * (start + spread);
      const a = away + (seeded(of * 7 + 3) - 0.5) * 0.9 * u * u;
      const wander = spread * u * (0.09 * Math.sin(u * 5.6 + of * 2.3) + 0.03 * Math.sin(u * 11 + of));
      out[0] = footX + r * Math.cos(a) - wander * Math.sin(a);
      out[1] = GROUND + w1 * y1 + w2 * y2 - w3 * deep;
      out[2] = footZ + (r * Math.sin(a) + wander * Math.cos(a)) * mix(1, 0.72, ease(0, 0.5, u));
    };
    const taper = mix(1.35, 0.9, big);
    const rootThick = (u: number) => limb * mix(1.2, 1.42, big) * (1 - u) ** taper;

    if (nth === 0)
      for (let i = 0; i < ROOT; i++) {
        const u = (1 - i / ROOT) ** 1.2;
        rootAt(u, A);
        node[at] = A[0];
        node[at + 1] = A[1];
        node[at + 2] = A[2];
        node[at + 3] = rootThick(u) + 0.0008;
        at += 4;
      }
    else {
      // A rootlet slips out of the side of its root and goes its own way.
      const out = thread.rootSplit;
      const side = (nth % 2 ? 1 : -1) * (0.3 + 0.35 * seeded(thread.seed + 21)) * spread;
      for (let i = 0; i < ROOT; i++) {
        const v = 1 - i / (ROOT - 1);
        rootAt(out + v * (1 - out) * 0.72, A);
        const off = v ** 1.7;
        node[at] = A[0] - side * off * Math.sin(away) + 0.12 * side * off * Math.sin(v * 6 + of);
        node[at + 1] = A[1] - off * deep * (0.1 + 0.5 * seeded(thread.seed + 9));
        node[at + 2] = A[2] + side * off * Math.cos(away);
        node[at + 3] = nth < 3 ? 0.52 * rootThick(out) * (1 - v) ** 0.8 + 0.0007 : 0;
        at += 4;
      }
    }

    // ---- up the trunk ----
    if (nth === 0)
      for (let i = 0; i < STEM; i++) {
        const q = i / (STEM - 1);
        // Its points lie closer together at the foot, where it bends.
        const k = q * (0.12 + 0.88 * q);
        const h = height * k;
        stemAt(h, length, crown, A);
        const y = h * length;
        const a = around - TWIST * (1 - k) + wrap(ring.foot[of] - around) * (1 - ease(0, 0.75, k)) + wrap(b.around - around) * ease(0.3, 1, k);
        const r = place * (1 - 0.12 * k) + foot * (0.85 * Math.exp(-y / (0.5 * girth)) + 0.4 * Math.exp(-y / (2.6 * girth)));
        node[at] = A[0] + r * Math.cos(a);
        node[at + 1] = A[1];
        node[at + 2] = A[2] + r * Math.sin(a);
        node[at + 3] = limb * (1 + mix(0.2, 0.42, big) * Math.exp(-y / (1.4 * girth)) - 0.06 * k);
        at += 4;
      }
    else
      for (let i = 0; i < STEM; i++) {
        for (let k = 0; k < 3; k++) node[at + k] = node[at - 4 + k];
        node[at + 3] = 0;
        at += 4;
      }

    // ---- along the bough: the limb all the way, a twig only just before it leaves ----
    const split = thread.split;
    const wire = nth === 0 ? 1.45 * thin : thin * 0.94 * Math.sqrt(mine);
    const leave = place * 0.88;
    for (let i = 0; i < BOUGH; i++) {
      const u = nth === 0 ? (i + 0.6) / (BOUGH - 0.4) : Math.max(0, split - 0.2 * (1 - i / (BOUGH - 1)));
      curveAt(b, u, A);
      const near = leave * Math.exp(-u * 7);
      node[at] = A[0] + near * Math.cos(b.around);
      node[at + 1] = A[1];
      node[at + 2] = A[2] + near * Math.sin(b.around);
      node[at + 3] = nth === 0 ? mix(limb * 0.94, wire, u ** 0.62) : wire;
      at += 4;
    }

    // ---- its own twig, or the last of the tip ----
    curveAt(b, Math.min(1, split), A);
    curveAt(b, Math.max(0, split - 0.05), B);
    let tx = A[0] - B[0];
    let ty = A[1] - B[1];
    let tz = A[2] - B[2];
    let size = len(tx, ty, tz) || 1;
    tx /= size;
    ty /= size;
    tz /= size;
    const grown = nth === 0 ? ease(0.36, 0.95, age) : ease(0.36 + 0.2 * split * 0.6, 0.86 + 0.14 * split, age) * mine;
    const long = thread.long * crowd * grown * (nth === 0 ? 0.62 : 1);
    // Square to the bough: `flat`, and what is square to both.
    const [fx, , fz] = b.flat;
    const qx = -fz * ty;
    const qy = fz * tx - fx * tz;
    const qz = fx * ty;
    const ca = Math.cos(thread.around);
    const sa = Math.sin(thread.around);
    const wide = nth === 0 ? 0.12 : thread.wide;
    let vx = tx * (1 - wide * 0.35) + (fx * ca + qx * sa) * wide;
    let vy = ty * (1 - wide * 0.35) + qy * sa * wide + 0.1;
    let vz = tz * (1 - wide * 0.35) + (fz * ca + qz * sa) * wide;
    let px = node[at - 4];
    let py = node[at - 3];
    let pz = node[at - 2];
    const step = long / TWIG;
    for (let i = 0; i < TWIG; i++) {
      size = len(vx, vy, vz) || 1;
      px += (vx / size) * step;
      py += (vy / size) * step;
      pz += (vz / size) * step;
      node[at] = px;
      node[at + 1] = py;
      node[at + 2] = pz;
      node[at + 3] = wire * (nth === 0 ? 0.92 - 0.74 * ((i + 1) / TWIG) : 0.7 - 0.52 * ((i + 1) / TWIG)) * (grown > 0.001 || nth === 0 ? 1 : 0);
      // Up towards the light, with a kink at every leaf.
      vy += 0.09 + 0.05 * i * 0.3;
      vx += 0.16 * Math.sin(thread.seed * 3 + i * 1.9);
      vz += 0.16 * Math.sin(thread.seed * 5 + i * 2.3);
      at += 4;
    }

    // ---- a direction square to the thread, carried along so that it never twists by itself ----
    let nx = 0;
    let ny = 0;
    let nz = 1;
    let run = 0;
    for (let i = 0; i < POINTS; i++) {
      const here = first + i * 4;
      const before = first + Math.max(0, i - 1) * 4;
      const after = first + Math.min(POINTS - 1, i + 1) * 4;
      let wx = node[after] - node[before];
      let wy = node[after + 1] - node[before + 1];
      let wz = node[after + 2] - node[before + 2];
      const l = len(wx, wy, wz);
      if (l > 1e-6) {
        wx /= l;
        wy /= l;
        wz /= l;
        const d = nx * wx + ny * wy + nz * wz;
        nx -= wx * d;
        ny -= wy * d;
        nz -= wz * d;
        const m = len(nx, ny, nz);
        if (m > 1e-4) {
          nx /= m;
          ny /= m;
          nz /= m;
        } else {
          nx = wy;
          ny = -wx;
          nz = 0;
        }
      }
      if (i) run += len(node[here] - node[here - 4], node[here + 1] - node[here - 3], node[here + 2] - node[here - 2]);
      turn[here] = nx;
      turn[here + 1] = ny;
      turn[here + 2] = nz;
      turn[here + 3] = run;
    }
  }

  // ---- the leaves ----
  const { spot, way, face, axis, tip } = s;
  const middle = GROUND + 0.56 * tall;
  const each = leaves.length / n;
  /** How far the leaves have moved from the branches out onto the twigs. */
  const out = ease(0, 0.6, crown);
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    const o = i * 4;
    const { of, first, seed } = leaf;
    const b = boughs[of];
    let px = 0;
    let py = 0;
    let pz = 0;
    let ax = 0;
    let ay = 0;
    let az = 0;
    /** How far it leans out from its branch. */
    let wide = 0;
    let sizeOf = 0;
    let l = 1;

    // ---- on its twig ----
    if (out > 0 || first < 0) {
      const thread = threads[leaf.thread];
      const along = leaf.at * TWIG;
      const j = Math.min(TWIG - 1, Math.floor(along));
      const p = (leaf.thread * POINTS + POINTS - TWIG - 1 + j) * 4;
      ax = node[p + 4] - node[p];
      ay = node[p + 5] - node[p + 1];
      az = node[p + 6] - node[p + 2];
      px = node[p] + ax * (along - j);
      py = node[p + 1] + ay * (along - j);
      pz = node[p + 2] + az * (along - j);
      l = len(ax, ay, az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      wide = mix(1.25, 0.6, leaf.at);
      const born = 0.42 + 0.24 * thread.split + 0.18 * leaf.at;
      const open = first < 0 ? ease(born, born + 0.2, age) * clamp(awake - thread.nth + (thread.nth === 0 ? 1 : 0)) : 1;
      sizeOf = (0.29 + 0.13 * seed) * (each > 80 ? 0.86 : 1) * crowd ** 0.6 * open;
    }

    // ---- along the small plant's branch ----
    if (first >= 0 && out < 1) {
      const x = n > 1 ? of / (n - 1) : 1;
      const u = mix(mix(0.16, 0.54, fan), 1, first ** 0.8);
      curveAt(b, u, A);
      curveAt(b, u - 0.08, B);
      const bx = A[0] - B[0];
      const by = A[1] - B[1];
      const bz = A[2] - B[2];
      l = len(bx, by, bz) || 1;
      const born = 0.01 + 0.1 * x + 0.08 * first;
      const young = mix(0.122, 0.096, fan) * tall * crowd * (0.8 + 0.4 * seed) * (0.76 + 0.38 * Math.sin(Math.PI * (0.12 + 0.72 * first))) * ease(born, born + 0.1, age);
      px = mix(A[0], px, out);
      py = mix(A[1], py, out);
      pz = mix(A[2], pz, out);
      ax = mix(bx / l, ax, out);
      ay = mix(by / l, ay, out);
      az = mix(bz / l, az, out);
      // Spread wide near the stem, closer to the branch at its tip.
      wide = mix(mix(mix(1.35, 0.62, first ** 1.3), mix(1.5, 0.3, first ** 1.7), fan), wide, out);
      sizeOf = mix(young, sizeOf, out);
    }

    // ---- all the way round it, each a golden angle on from the last ----
    l = len(ax, ay, az) || 1;
    ax /= l;
    ay /= l;
    az /= l;
    const [fx, , fz] = b.flat;
    let d = fx * ax + fz * az;
    let ux = fx - ax * d;
    let uy = -ay * d;
    let uz = fz - az * d;
    l = len(ux, uy, uz) || 1;
    ux /= l;
    uy /= l;
    uz /= l;
    const c = Math.cos(leaf.turn) * Math.sin(wide);
    const q = Math.sin(leaf.turn) * Math.sin(wide);
    const e = Math.cos(wide);
    let tx = ax * e + ux * c + (ay * uz - az * uy) * q;
    let ty = ay * e + uy * c + (az * ux - ax * uz) * q + 0.15;
    let tz = az * e + uz * c + (ax * uy - ay * ux) * q;
    // In a crown that is spread out no leaf is seen from its edge. Half of them lie in front of their twig, half behind it.
    pz += fan * tall * (tz > -0.25 ? 0.022 : -0.012);
    tz *= 1 - 0.62 * fan;
    l = len(tx, ty, tz) || 1;
    tx /= l;
    ty /= l;
    tz /= l;
    // It faces up and away from the middle of the crown, so that the plant looks full from every side.
    let ox = px;
    let oy = (py - middle) * 1.3;
    let oz = pz;
    l = len(ox, oy, oz) || 1;
    ox = ox / l + 0.4 * (seeded(i + 700) - 0.5);
    oy = oy / l + 0.42;
    oz = oz / l + 0.4 * (seeded(i + 900) - 0.5) + 1.5 * fan;
    d = ox * tx + oy * ty + oz * tz;
    ox -= d * tx;
    oy -= d * ty;
    oz -= d * tz;
    l = len(ox, oy, oz) || 1;
    spot[o] = px;
    spot[o + 1] = py;
    spot[o + 2] = pz;
    spot[o + 3] = sizeOf;
    way[o] = tx;
    way[o + 1] = ty;
    way[o + 2] = tz;
    way[o + 3] = 0.5 + 0.5 * (seed - 0.4);
    face[o] = ox / l;
    face[o + 1] = oy / l;
    face[o + 2] = oz / l;
    face[o + 3] = 0.3 + 0.16 * seeded(i + 300);
    axis[o] = ax;
    axis[o + 1] = ay;
    axis[o + 2] = az;
  }
  for (let of = 0; of < n; of++) {
    curveAt(boughs[of], 1, A);
    for (let k = 0; k < 3; k++) tip[of * 3 + k] = A[k];
  }
  s.age = age;
  s.fan = fan;
  s.top = tall;
  return s;
}

/** Half a leaf's width at `u` of its length: full near the stalk, with a clear point. */
export const halfWidth = (u: number) => (u <= 0 || u >= 1 ? 0 : 0.8 * u ** 0.58 * (1 - u) ** 0.88);

/** A point on a leaf of a shape: `u` along it (0–1), `v` across, in leaf lengths. The shader bends its leaves the same way. */
export function leafPoint(s: Shape, i: number, u: number, v: number): [number, number, number] {
  const o = i * 4;
  const L = s.spot[o + 3];
  const k = Math.abs(s.way[o + 3]) < 0.02 ? 0.02 : s.way[o + 3];
  const fold = s.face[o + 3];
  const D = [s.way[o], s.way[o + 1], s.way[o + 2]];
  const N = [s.face[o], s.face[o + 1], s.face[o + 2]];
  const S = [D[1] * N[2] - D[2] * N[1], D[2] * N[0] - D[0] * N[2], D[0] * N[1] - D[1] * N[0]];
  const x = Math.sin(k * u) / k;
  const y = -(1 - Math.cos(k * u)) / k;
  const across = v * Math.cos(fold);
  const rise = Math.abs(v) * Math.sin(fold);
  const c = Math.cos(k * u);
  const q = Math.sin(k * u);
  return [0, 1, 2].map((a) => s.spot[o + a] + L * (D[a] * x + N[a] * y + S[a] * across + (N[a] * c + D[a] * q) * rise)) as [number, number, number];
}

/** One answer. It has no body of its own on the plant: it flies in as a firefly and goes to a leaf of its question. */
export interface LightSeat {
  of: number;
  nth: number;
  /** Of how many on the same question. */
  total: number;
}

/** More than this can't be told apart. */
export const MOST_LIGHTS = 14;

export function lightSeats(counts: readonly number[]): LightSeat[] {
  return counts.flatMap((count, of) => {
    const total = Math.min(MOST_LIGHTS, count);
    return Array.from({ length: total }, (_, nth) => ({ of, nth, total }));
  });
}

/** Which leaf each answer goes to: spread over its branch, from the stem outwards. */
export function leafOf(plant: Plant, { of, nth, total }: LightSeat): number {
  const each = plant.leaves.length / plant.n;
  let i = of * each + Math.floor(((nth + 0.5) / total) * each);
  // One that is there at every age.
  while (plant.leaves[i].first < 0 && i > of * each) i--;
  while (plant.leaves[i].first < 0) i++;
  return i;
}
