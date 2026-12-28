// The tree without 3D: dark wood, thin veins of light, leaves. Small ones on cards and in lists always look like this, and
// so does the big one where a device can't draw it in 3D. The same branches in the same places.
import { memo, useId, useMemo } from "react";
import type { CSSProperties } from "react";
import { fewer } from "./looks";
import type { LightSeat } from "./plant";
import { FORK, FULL, GROUND, lightSeats, treeOf } from "./shape";
import type { Path } from "./shape";
import type { BranchLook, LightLook } from "./stage";

const f = (n: number) => n.toFixed(3).replace(/\.?0+$/, "");
const VIEW = `${-FULL} ${-FULL} ${FULL * 2} ${FULL * 2}`;

/** How it is drawn, by the room there is. Lengths are in tree units. */
const SIZES = {
  /** A thumb or smaller: neighbours share a branch. */
  small: { most: 7, vein: 0.12, wood: 0.062, side: 0.34, twigs: false, leaves: 84, long: 3.6 },
  /** On a card. */
  medium: { most: 11, vein: 0.05, wood: 0.022, side: 0.2, twigs: false, leaves: 300, long: 2.2 },
  /** As big as the page. */
  large: { most: 60, vein: 0.02, wood: 0.004, side: 0, twigs: true, leaves: 820, long: 1.5 },
} as const;
export type FlatSize = keyof typeof SIZES;

export interface FlatLeaf {
  d: string;
  /** Where on its strand it hangs: light that has climbed this far has reached it. */
  reach: number;
  /** One in three catches more light. */
  light: boolean;
}

export interface Line {
  /** The wood of this branch, root and all, as one filled shape. */
  wood: string;
  /** Its vein, from the ground to the tip. */
  vein: string;
  leaves: FlatLeaf[];
  /** 0 at the back of the crown, 1 at the front. */
  near: number;
  /** Where light that has climbed to `reach` stands, and what share of the vein that is. */
  at: (reach: number) => { x: number; y: number; share: number };
}

/** Through the midpoints, so a few points still give a smooth line. */
function smooth(points: readonly (readonly [number, number])[]): string {
  let d = "";
  for (let k = 1; k < points.length - 1; k++) {
    const [x, y] = points[k];
    const [nx, ny] = points[k + 1];
    d += `Q${f(x)} ${f(y)} ${f((x + nx) / 2)} ${f((y + ny) / 2)}`;
  }
  const [x, y] = points[points.length - 1];
  return `${d}L${f(x)} ${f(y)}`;
}

/** The outline of a piece of wood: thick at one end, thin at the other. */
function outline(p: Path, least: number): string {
  const keep = p.at.map((_, i) => i).filter((i) => i % 2 === 0 || i === p.at.length - 1);
  const sides = keep.map((i, k) => {
    const a = p.at[keep[Math.max(0, k - 1)]];
    const b = p.at[keep[Math.min(keep.length - 1, k + 1)]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const r = Math.max(p.thick[i], least * (0.45 + 0.55 * Math.min(1, p.thick[i] / 0.05)));
    const [nx, ny] = [((b[1] - a[1]) / long) * r, ((b[0] - a[0]) / long) * r];
    const [x, y] = [p.at[i][0], -p.at[i][1]];
    return [[x + nx, y + ny] as const, [x - nx, y - ny] as const];
  });
  const there = sides.map((s) => s[0]);
  const back = sides.map((s) => s[1]).reverse();
  return `M${f(there[0][0])} ${f(there[0][1])}${smooth(there)}L${f(back[0][0])} ${f(back[0][1])}${smooth(back)}Z`;
}

/** A pointed leaf: two curves from the stalk to the tip. */
function leaf(x: number, y: number, dx: number, dy: number, long: number): string {
  const flat = Math.hypot(dx, dy) || 1;
  // One that points towards you looks shorter.
  const l = long * Math.max(0.45, Math.min(1, flat));
  const [ux, uy] = [dx / flat, dy / flat];
  const [mx, my] = [x + ux * l * 0.45, y + uy * l * 0.45];
  const w = long * 0.3;
  return `M${f(x)} ${f(y)}Q${f(mx - uy * w)} ${f(my + ux * w)} ${f(x + ux * l)} ${f(y + uy * l)}Q${f(mx + uy * w)} ${f(my - ux * w)} ${f(x)} ${f(y)}Z`;
}

function lineOf(all: Path[], leaves: FlatLeaf[], size: FlatSize): Line {
  const { wood, side, twigs } = SIZES[size];
  const main = all.find((p) => p.rank === 0)!;
  // Side branches down to a certain length: shorter ones wouldn't show.
  const offshoots = all.filter((p) => (p.rank === 1 || (twigs && p.rank === 2)) && Math.hypot(p.at[0][0] - p.at[p.at.length - 1][0], p.at[0][1] - p.at[p.at.length - 1][1]) > side);
  const ground = main.reach.findIndex((r) => r >= 0);
  const up = main.at.slice(ground).map((a) => [a[0], -a[1]] as const);
  const reach = main.reach.slice(ground);
  const far = [0];
  for (let i = 1; i < up.length; i++) far.push(far[i - 1] + Math.hypot(up[i][0] - up[i - 1][0], up[i][1] - up[i - 1][1]));
  const thin = up.filter((_, i) => i % 3 === 0 || i === up.length - 1);
  return {
    wood: [...offshoots, main].map((p) => outline(p, wood)).join(""),
    vein: `M${f(thin[0][0])} ${f(thin[0][1])}${smooth(thin)}`,
    leaves,
    near: Math.min(1, Math.max(0, 0.5 + main.at[main.at.length - 6][2] / 2)),
    at(r) {
      let i = reach.findIndex((x) => x >= r);
      if (i < 1) i = r <= reach[0] ? 1 : reach.length - 1;
      const k = Math.min(1, Math.max(0, (r - reach[i - 1]) / (reach[i] - reach[i - 1] || 1)));
      const mix = (a: number, b: number) => a + (b - a) * k;
      return { x: mix(up[i - 1][0], up[i][0]), y: mix(up[i - 1][1], up[i][1]), share: mix(far[i - 1], far[i]) / far[far.length - 1] };
    },
  };
}

const kept = new Map<string, Line[]>();
/** The lines of a tree with `n` branches, worked out once. */
export function linesOf(n: number, size: FlatSize = "large"): Line[] {
  const key = `${size}${n}`;
  let lines = kept.get(key);
  if (!lines) {
    const { leaves, long } = SIZES[size];
    const tree = treeOf(n, leaves);
    const hung = Array.from({ length: n }, (): FlatLeaf[] => []);
    for (const l of tree.leaves) hung[l.of].push({ d: leaf(l.at[0], -l.at[1], l.way[0], -l.way[1], l.size * long), reach: l.reach, light: l.seed > 0.66 });
    lines = Array.from({ length: n }, (_, i) => lineOf(tree.paths.filter((p) => p.of === i), hung[i], size));
    kept.set(key, lines);
  }
  return lines;
}

/** How far up its strand the light of a branch stands. */
export const frontOf = (lit: number) => FORK + 0.05 + (0.95 - FORK) * Math.min(1, lit);

/** A branch's leaves in one path: the ones that light has reached or hasn't, the lighter or the darker ones. */
export const leavesOf = (line: Line, lit: number, reached: boolean, light: boolean) => {
  const front = lit > 0 ? frontOf(lit) + 0.04 : -1;
  return line.leaves.filter((l) => l.light === light && l.reach <= front === reached).map((l) => l.d).join("");
};

const dots = (at: readonly { x: number; y: number }[], r: number) => at.map((p) => `M${f(p.x - r)} ${f(p.y)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0`).join("");

export interface FlatProps {
  branches: readonly BranchLook[];
  /** Only a large one shows every answer. */
  lights?: readonly LightLook[];
  seats?: readonly LightSeat[];
  /** Below 0.5 nobody has asked about it yet: it is asleep. */
  open?: number;
  size?: FlatSize;
  label?: string;
  className?: string;
}

export const FlatTree = memo(function FlatTree({ branches: all, lights, seats, open = 1, size = "small", label, className = "" }: FlatProps) {
  const id = useId();
  const { most, vein } = SIZES[size];
  const branches = useMemo(() => fewer(all, most), [all, most]);
  const lines = linesOf(branches.length, size);
  // The ones at the back first.
  const order = useMemo(() => lines.map((_, i) => i).sort((a, b) => lines[a].near - lines[b].near), [lines]);
  const drawn = useMemo(() => {
    const spots = seats ? lightSeats(treeOf(all.length), all.map((_, of) => seats.filter((s) => s.of === of).length)) : [];
    const seat = (you: 0 | 1, r: number) => (lights ? dots(spots.filter((_, i) => lights[i]?.on > 0.5 && lights[i].you === you).map((s) => ({ x: s.at[0], y: -s.at[1] })), r) : "");
    return {
      leaves: branches.map((b, i) => (b.shed > 0 ? null : [leavesOf(lines[i], b.lit, false, false), leavesOf(lines[i], b.lit, false, true), leavesOf(lines[i], b.lit, true, false), leavesOf(lines[i], b.lit, true, true)])),
      you: [seat(1, 0.13), seat(1, 0.034)],
      heard: [seat(0, 0.11), seat(0, 0.03)],
    };
  }, [branches, lines, lights, seats]);
  const warm = branches.reduce((sum, b) => sum + b.lit, 0) / Math.max(1, branches.length);
  const cold = branches.some((b) => b.whose === 1);
  return (
    <svg className={`flat is-${size}${open < 0.5 ? " is-asleep" : ""} ${className}`} viewBox={VIEW} style={{ "--vein": vein } as CSSProperties} focusable="false" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <defs>
        {["glow", "cool"].slice(0, cold ? 2 : 1).map((c) => (
          <linearGradient key={c} id={`${id}${c}`} gradientUnits="userSpaceOnUse" x1="0" y1={-GROUND} x2="0" y2="-0.5">
            <stop offset="0" stopColor={`var(--${c}-deep)`} />
            <stop offset="0.55" stopColor={`var(--${c})`} stopOpacity="0.92" />
            <stop offset="1" stopColor={`var(--${c})`} />
          </linearGradient>
        ))}
        <radialGradient id={`${id}halo`}>
          <stop offset="0" stopColor={`var(--${cold ? "cool" : "glow"})`} stopOpacity="0.34" />
          <stop offset="0.5" stopColor={`var(--${cold ? "cool" : "glow"})`} stopOpacity="0.1" />
          <stop offset="1" stopColor={`var(--${cold ? "cool" : "glow"})`} stopOpacity="0" />
        </radialGradient>
      </defs>
      {warm > 0.01 && <circle className="flat-halo" cy="-0.35" r="2.4" fill={`url(#${id}halo)`} opacity={(0.35 + 0.65 * warm).toFixed(2)} />}
      {order.map((i) => {
        const b = branches[i];
        const l = lines[i];
        const leaves = drawn.leaves[i];
        const state = b.shed > 0 ? " is-gone" : `${b.whose ? " is-rival" : ""}${b.focus > 0 ? " is-near" : b.focus < 0 ? " is-aside" : ""}${b.hope > 0 ? " is-hoped" : ""}${b.heard > 0 ? " is-heard" : ""}`;
        const light = `url(#${id}${b.whose ? "cool" : "glow"})`;
        return (
          <g key={i} className={`flat-branch${state}`} style={{ "--i": i, "--near": l.near.toFixed(2), "--share": l.at(frontOf(b.lit || 1)).share.toFixed(3) } as CSSProperties}>
            <path className="flat-wood" d={l.wood} />
            {leaves && (
              <>
                <path className="flat-leaf" d={leaves[0]} />
                <path className="flat-leaf is-pale" d={leaves[1]} />
                {b.hope > 0 && <path className="flat-hope" d={l.vein} pathLength={1} />}
                {b.lit > 0 && (
                  <>
                    <path className="flat-lit is-wide" d={l.vein} pathLength={1} style={{ stroke: light }} />
                    <path className="flat-lit" d={l.vein} pathLength={1} style={{ stroke: light }} />
                    <path className="flat-leaf is-lit" d={leaves[2]} />
                    <path className="flat-leaf is-lit is-pale" d={leaves[3]} />
                  </>
                )}
              </>
            )}
          </g>
        );
      })}
      {drawn.heard[1] && (
        <g className="flat-light is-heard">
          <path d={drawn.heard[0]} />
          <path d={drawn.heard[1]} />
        </g>
      )}
      {drawn.you[1] && (
        <g className="flat-light">
          <path d={drawn.you[0]} />
          <path d={drawn.you[1]} />
        </g>
      )}
    </svg>
  );
});
