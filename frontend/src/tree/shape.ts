// Where every root, branch, leaf and light of the tree is. Worked out once per number of questions, and shared by the 3D
// tree, the flat drawing and the pointer, so they never disagree. Pure.
//
// One question is one strand. It starts as a root, twists up through the trunk with the others, and leaves it as a branch
// of its own. Lengths are in tree units: the whole tree fits a square of 2 × FULL, y up, with the trunk at x = 0.

export const FULL = 2.36;
/** The height where trunk and roots meet. */
export const GROUND = -1.28;
/** The same height, as a share of the tree's square from the top. Style sheets know it as --foot (tree.css). */
export const FOOT = (FULL - GROUND) / (2 * FULL);
/** How far along its strand a branch leaves the trunk. `reach` runs from 0 at the ground to 1 at the tip, and to -1 at the end of the root. */
export const FORK = 0.34;

export type Vec = readonly [x: number, y: number, z: number];

export interface Path {
  /** The question it belongs to. */
  of: number;
  /** 0 a whole strand, 1 a side branch or rootlet, 2 a twig. */
  rank: 0 | 1 | 2;
  at: Vec[];
  thick: number[];
  reach: number[];
  /** 0–1 per point: how deep inside the trunk it is, where little light gets. */
  buried: number[];
}

export interface Leaf {
  of: number;
  at: Vec;
  way: Vec;
  reach: number;
  size: number;
  seed: number;
}

export interface Perch {
  at: Vec;
  reach: number;
}

export interface Skeleton {
  n: number;
  paths: Path[];
  leaves: Leaf[];
  /** Per question: where its lights can sit, from the trunk outwards. */
  perches: Perch[][];
  /** Per question: points along its branch, for the pointer. */
  trail: Vec[][];
}

/** The same "random" number for the same thing, everywhere. */
export function seeded(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** A row of such numbers. */
function dice(seed: number): () => number {
  let a = Math.floor(seed * 7919 + 17) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const plus = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const from = (a: Vec, b: Vec): Vec => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec): Vec => {
  const l = size(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const curve = (a: Vec, b: Vec, c: Vec, d: Vec, t: number): Vec => {
  const o = 1 - t;
  const k = [o * o * o, 3 * o * o * t, 3 * o * t * t, t * t * t];
  return [0, 1, 2].map((i) => k[0] * a[i] + k[1] * b[i] + k[2] * c[i] + k[3] * d[i]) as unknown as Vec;
};
/** A slow, never repeating wobble around 0. */
const wobble = (x: number, seed: number) => 0.55 * Math.sin(x * 2.3 + seed * 17.1) + 0.3 * Math.sin(x * 5.1 + seed * 31.7) + 0.15 * Math.sin(x * 11.3 + seed * 7.9);

/** Which way question `i`'s branch goes, in radians from straight up. Left to right, the way the arrow keys go. */
export function branchAngle(i: number, n: number): number {
  if (n < 2) return 0;
  return (((i + 0.5) / n) * 2 - 1) * Math.min(1.84, 0.7 + 0.19 * n);
}

/** The trunk isn't a pole: it leans one way and then the other. */
const axis = (y: number): Vec => [0.085 * Math.sin(1.75 * (y - GROUND)), y, 0.05 * Math.sin(1.4 * (y - GROUND) + 0.8) - 0.036];

/** Where a branch's end is: on a wide dome. */
function tipOf(i: number, n: number): Vec {
  const a = branchAngle(i, n);
  const deep = n < 3 ? 0 : 0.86 * Math.sin(i * 2.4 + 0.9);
  const long = (0.9 + 0.17 * seeded(i + 31)) * (1 - 0.1 * Math.abs(deep));
  return [Math.sin(a) * 2.06 * long, 0.33 + Math.cos(a) * 1.72 * long, deep * 1.2 * long];
}

const TRUNK = 13;
const LIMB = 24;
const ROOT = 17;

/** `leaves` in all, shared out evenly. */
export function growTree(n: number, leaves: number): Skeleton {
  const paths: Path[] = [];
  const perches: Perch[][] = [];
  const trail: Vec[][] = [];
  const grown: Leaf[] = [];
  const all = Array.from({ length: n }, (_, i) => i);

  // ---- who sits where in the trunk ----
  // The branches in the middle stay in the trunk longest, so they run up the inside of it.
  const inside = [...all].sort((a, b) => Math.abs(branchAngle(a, n)) - Math.abs(branchAngle(b, n)));
  const ring: number[] = [];
  inside.forEach((i, k) => (ring[i] = n < 2 ? 0 : Math.sqrt((k + 0.55) / n)));
  // Round the trunk they keep the order in which they leave it, so they twist without tangling.
  const leaving = all.map((i) => {
    const tip = tipOf(i, n);
    return Math.atan2(tip[2], tip[0]);
  });
  const round = [...all].sort((a, b) => leaving[a] - leaving[b]);
  const start = round.reduce((sum, i, k) => sum + (leaving[i] - (k / n) * Math.PI * 2), 0) / Math.max(1, n);
  const seat: number[] = [];
  round.forEach((i, k) => (seat[i] = start + (k / n) * Math.PI * 2));

  const stout = clamp(0.6 + 0.045 * n, 0.68, 1.12);
  const girth = (y: number) => stout * (0.2 + 0.2 * Math.exp(-(y - GROUND) / 0.2) + 0.05 * smooth(-0.75, 0.1, y));
  const strand = (y: number) => (girth(y) * 1.2) / Math.sqrt(Math.max(1, n));

  for (const i of all) {
    const roll = dice(i + n * 0.37 + 1);
    const angle = branchAngle(i, n);
    const u = n < 2 ? 0 : angle / branchAngle(n - 1, n);
    const fork = -0.46 + 0.74 * clamp(1 - Math.abs(u)) ** 0.85 + 0.07 * (roll() - 0.5);
    const tip = tipOf(i, n);
    const seed = seeded(i + 5);

    /** The strand inside the trunk, `y` between the ground and its fork. */
    const inTrunk = (y: number): Vec => {
      const down = (fork - y) / (fork - GROUND);
      const turn = mix(leaving[i], seat[i], smooth(0, 1, down)) + 2.1 * down;
      const out = ring[i] * girth(y) * (0.86 + 0.07 * wobble(y * 3, seed));
      const c = axis(y);
      return [c[0] + Math.cos(turn) * out, y, c[2] + Math.sin(turn) * out];
    };

    const at: Vec[] = [];
    const thick: number[] = [];
    const reach: number[] = [];
    const buried: number[] = [];

    // ---- the root, from its far end to the ground ----
    const foot = inTrunk(GROUND);
    const heart = axis(GROUND);
    const away = unit([foot[0] - heart[0] + (seed - 0.5) * 0.05, 0, (foot[2] - heart[2]) * 0.8 + 0.02]);
    const far = (1.05 + 0.75 * roll()) * (0.62 + 0.38 * Math.abs(away[0]));
    const drop = 0.3 + 0.5 * roll();
    const end: Vec = [foot[0] + away[0] * far, GROUND - drop, foot[2] + away[2] * far];
    const rootAt = (t: number): Vec => {
      const p = curve(foot, plus(foot, [away[0] * 0.14, -0.2, away[2] * 0.14]), plus(foot, [away[0] * far * 0.45, -0.16 - drop * 0.25, away[2] * far * 0.45]), end, t);
      const sway = 0.075 * smooth(0, 0.35, t);
      return [p[0] + sway * wobble(t * 4.2, seed + 1), p[1] + sway * 0.8 * wobble(t * 4.7, seed + 2), p[2] + sway * wobble(t * 3.7, seed + 3)];
    };
    const rootThick = (t: number) => strand(GROUND) * (1 - t) ** 0.95 + 0.006;
    for (let k = ROOT; k > 0; k--) {
      const t = k / ROOT;
      at.push(rootAt(t));
      thick.push(rootThick(t));
      reach.push(-t);
      buried.push(0.35 * (1 - smooth(0, 0.3, t)));
    }
    for (let k = 0; k < 3; k++) {
      const t0 = 0.3 + 0.21 * k + 0.08 * roll();
      const base = rootAt(t0);
      const along = unit(from(rootAt(t0 - 0.03), rootAt(t0 + 0.03)));
      const side = unit(cross(along, [0, 0, 1]));
      const free = plus(plus(along, side, (k % 2 ? -1 : 1) * (0.5 + 0.4 * roll())), [0, -0.25, (roll() - 0.5) * 0.9]);
      // Along the ground or into it, never up into the air.
      const way = unit([free[0], Math.min(free[1], -0.1), free[2]]);
      const long = (0.34 + 0.34 * roll()) * (1 - 0.35 * t0);
      paths.push(offshoot(i, 1, base, along, way, long, rootThick(t0) * 0.55, -t0, -Math.min(1, t0 + 0.4), 8, seed + k + 11, 0.05));
    }

    // ---- up through the trunk ----
    for (let k = 0; k <= TRUNK; k++) {
      const y = mix(GROUND, fork, k / TRUNK);
      at.push(inTrunk(y));
      thick.push(strand(y));
      reach.push((FORK * k) / TRUNK);
      buried.push(1 - 0.5 * smooth(0.75, 1, k / TRUNK));
    }

    // ---- and out as a branch ----
    const leave = at[at.length - 1];
    const long = size(from(leave, tip));
    const lean = unit([tip[0] - leave[0], 0, tip[2] - leave[2]]);
    const low = Math.min(1, Math.abs(angle) / 1.6);
    const c1 = plus(leave, unit([lean[0] * (0.25 + 0.75 * low), 1.05 - 0.35 * low, lean[2] * 0.6]), long * 0.36);
    // The ends lift again, like an old tree's.
    const c2 = plus(tip, unit([Math.sin(angle) * 1.05, 0.12 + Math.cos(angle) * 0.62, lean[2] * 0.35]), -long * 0.36);
    const branchAt = (t: number): Vec => {
      const p = curve(leave, c1, c2, tip, t);
      const sway = 0.085 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (long / 1.8);
      return [p[0] + sway * wobble(t * 3.4, seed + 4), p[1] + sway * wobble(t * 3.9, seed + 5), p[2] + sway * 1.3 * wobble(t * 3.1, seed + 6)];
    };
    const base = strand(fork);
    const branchThick = (t: number) => base * (1 - t) ** 0.9 * (1 - 0.12 * smooth(0, 0.2, t)) + 0.0065;
    for (let k = 1; k <= LIMB; k++) {
      const t = k / LIMB;
      at.push(branchAt(t));
      thick.push(branchThick(t));
      reach.push(FORK + (1 - FORK) * t);
      buried.push(0.5 * (1 - smooth(0, 0.16, t)));
    }
    paths.push({ of: i, rank: 0, at, thick, reach, buried });
    trail.push([0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.92, 1].map(branchAt));

    // ---- side branches, as long as their share of the sky allows ----
    const share = n < 2 ? 1.1 : Math.min(1.1, Math.min(1.84, 0.7 + 0.19 * n) / n);
    const many = Math.round(clamp(116 / n, 5, 13));
    const mine: Perch[] = [];
    const boughs: { path: Path; long: number }[] = [];
    for (let k = 0; k < many; k++) {
      const t0 = clamp(0.24 + (0.74 * (k + 0.35 + 0.5 * roll())) / many, 0.2, 0.97);
      const root = branchAt(t0);
      const along = unit(from(branchAt(t0 - 0.02), branchAt(Math.min(1, t0 + 0.02))));
      const flat = unit(cross(along, [0, 0, 1]));
      const hand = k % 2 ? -1 : 1;
      const open = 0.75 + 0.5 * roll();
      const way = unit(plus(plus(along, flat, hand * open), [0, 0.16, (roll() - 0.5) * 1.5]));
      const out = Math.hypot(root[0], root[1] - 0.1);
      const room = clamp(share * out * 1.75, 0.2, 0.72) * (0.72 + 0.5 * roll()) * (1.06 - 0.3 * t0);
      const here = FORK + (1 - FORK) * t0;
      const path = offshoot(i, 1, root, along, way, room, branchThick(t0) * 0.6, here, Math.min(1, here + 0.13), 8, seed + k * 0.31, 0.05);
      paths.push(path);
      boughs.push({ path, long: room });
      const last = path.at.length - 1;
      mine.push({ at: plus(path.at[last], unit(from(path.at[last - 1], path.at[last])), 0.035), reach: path.reach[last] });
      for (let j = 0; j < 3; j++) {
        const m = 2 + j * 2;
        const stemWay = unit(from(path.at[m - 1], path.at[m]));
        const aside = unit(cross(stemWay, [0, 0, 1]));
        const twigWay = unit(plus(plus(stemWay, aside, (j % 2 ? -1 : 1) * hand * (0.6 + 0.5 * roll())), [0, 0.12, (roll() - 0.5) * 1.3]));
        const twig = offshoot(i, 2, path.at[m], stemWay, twigWay, room * (0.34 + 0.24 * roll()), path.thick[m] * 0.62, path.reach[m], Math.min(1, path.reach[m] + 0.07), 5, seed + k + j * 0.4, 0.03);
        paths.push(twig);
        boughs.push({ path: twig, long: room * 0.5 });
        const e = twig.at.length - 1;
        if (j !== 1) mine.push({ at: plus(twig.at[e], unit(from(twig.at[e - 1], twig.at[e])), 0.03), reach: twig.reach[e] });
      }
    }
    mine.push({ at: plus(branchAt(1), unit(from(branchAt(0.96), branchAt(1))), 0.04), reach: 1 });
    perches.push(mine.sort((a, b) => a.reach - b.reach));

    // ---- leaves, where the wood is thin ----
    boughs.push({ path: { of: i, rank: 0, at: at.slice(-11), thick: thick.slice(-11), reach: reach.slice(-11), buried: [] }, long: long * 0.45 });
    const total = boughs.reduce((sum, b) => sum + b.long, 0);
    const count = Math.round(leaves / n);
    for (let k = 0; k < count; k++) {
      let pick = ((k + roll()) / count) * total;
      let b = 0;
      while (b < boughs.length - 1 && pick > boughs[b].long) pick -= boughs[b++].long;
      const { path } = boughs[b];
      const place = (0.15 + 0.85 * roll() ** 0.7) * (path.at.length - 1);
      const m = Math.min(path.at.length - 2, Math.floor(place));
      const k01 = place - m;
      const [a, z] = [path.at[m], path.at[m + 1]];
      const p: Vec = [mix(a[0], z[0], k01), mix(a[1], z[1], k01), mix(a[2], z[2], k01)];
      const any: Vec = [roll() - 0.5, roll() - 0.5, roll() - 0.5];
      const outward = unit([p[0], p[1] - 0.2, p[2]]);
      const way = unit(plus(plus(plus(unit(from(a, z)), unit(any), 0.95), outward, 0.35), [0, 0.18, 0]));
      grown.push({ of: i, at: plus(p, unit(any), 0.012), way, reach: mix(path.reach[m], path.reach[m + 1], k01), size: 0.05 + 0.055 * roll() ** 1.4, seed: roll() });
    }
  }
  return { n, paths, leaves: grown, perches, trail };
}

/** A thinner piece of wood that leaves another one, following it at first and then going its own way. */
function offshoot(of: number, rank: 1 | 2, base: Vec, along: Vec, way: Vec, long: number, thick: number, reachA: number, reachB: number, joints: number, seed: number, sway: number): Path {
  const b = plus(base, unit(plus(along, way, 0.7)), long * 0.34);
  const c = plus(base, way, long * 0.7);
  const d = plus(plus(base, way, long * 0.94), along, long * 0.22);
  const path: Path = { of, rank, at: [], thick: [], reach: [], buried: [] };
  for (let k = 0; k < joints; k++) {
    const t = k / (joints - 1);
    const p = curve(base, b, c, d, t);
    const w = sway * t * long;
    path.at.push([p[0] + w * wobble(t * 5, seed), p[1] + w * wobble(t * 5.6, seed + 0.3), p[2] + w * wobble(t * 4.6, seed + 0.7)]);
    path.thick.push(thick * (1 - t) ** 0.8 + 0.0042);
    path.reach.push(mix(reachA, reachB, t));
    path.buried.push(0);
  }
  return path;
}

export interface LightSeat {
  /** The question whose answer this is, and which of them. */
  of: number;
  nth: number;
  at: Vec;
  reach: number;
  size: number;
}

/** More answers than this and one light stands for several, or the tree turns to glitter. */
export const MOST_LIGHTS = 240;

/** One light per answer, spread along its own question's branch. `counts` is the number of answers per question. */
export function lightSeats(tree: Skeleton, counts: readonly number[]): LightSeat[] {
  const all = counts.reduce((a, b) => a + b, 0);
  const share = all > MOST_LIGHTS ? MOST_LIGHTS / all : 1;
  const seats: LightSeat[] = [];
  counts.forEach((c, of) => {
    const many = c ? Math.max(1, Math.round(c * share)) : 0;
    const perches = tree.perches[of] ?? [];
    const each = clamp(0.082 * (9 / Math.max(many, 1)) ** 0.22, 0.056, 0.1);
    for (let k = 0; k < many; k++) {
      const p = perches[Math.min(perches.length - 1, Math.floor(((k + 0.7) / many) * perches.length))];
      if (p) seats.push({ of, nth: Math.floor(k / share), at: p.at, reach: p.reach, size: each * (0.88 + 0.24 * seeded(of * 31 + k)) });
    }
  });
  return seats;
}

const kept = new Map<string, Skeleton>();
/** The same tree for the same number of questions, grown once. */
export function treeOf(n: number, leaves = 0): Skeleton {
  const key = `${n}/${leaves}`;
  let tree = kept.get(key);
  if (!tree) {
    tree = growTree(n, leaves);
    if (kept.size > 24) kept.clear();
    kept.set(key, tree);
  }
  return tree;
}

/** The branch nearest to a point of the flat drawing (tree units, y up), or null when none is near. */
export function branchAt(x: number, y: number, n: number): number | null {
  let best = 0.34;
  let found: number | null = null;
  treeOf(n).trail.forEach((points, i) => {
    for (const p of points) {
      const far = Math.hypot(p[0] - x, p[1] - y);
      if (far < best) [best, found] = [far, i];
    }
  });
  return found;
}
