// What is on the stage, kept outside React: which colour is on the wall, which trees stand where, and what their roots
// are joined to. A page only says where a tree's box is; whoever draws it (3D or flat) follows the box. No three.js in here.
import { useSyncExternalStore } from "react";
import type { LightSeat } from "./plant";

/** One colour of ground per part of the app. The colours themselves are in tokens.css. */
export type Paper = "forest" | "umber" | "slate" | "coal" | "moss" | "night";

/** The lens everything is drawn through: how far away it stands, and how much of the world it sees from top to bottom. */
const FOV = 26;
const AWAY = 19;
export const LENS = { fov: FOV, away: AWAY, tall: 2 * AWAY * Math.tan((FOV * Math.PI) / 360) } as const;

export interface Point {
  x: number;
  y: number;
}

/** Where the guiding firefly hovers, and which way it looks there: -1 left, 1 right. */
export interface Perch extends Point {
  look?: -1 | 1;
}

/** A square on the screen, by its middle, in CSS pixels. */
export interface Spot extends Point {
  /** From the tip of the crown to the end of the roots. */
  size: number;
}

export interface Soil {
  top: number;
  bottom: number;
}

export interface Pose {
  /** Radians: turned round its trunk, tipped towards you, and leaning. */
  yaw: number;
  pitch: number;
  roll: number;
}

export interface BranchLook {
  /** 0 (dark) to 1 (light has climbed to the very tip). */
  lit: number;
  /** 0: yours, gold. 1: a rival's, ice blue. */
  whose: 0 | 1;
  /** 1 pointed at, a little below 0 stepped back. */
  focus: number;
  /** Letting go of its leaves: 0 has them all, about 1.4 is bare. */
  shed: number;
  /** Light running along a branch that could still light up. */
  hope: number;
  /** 0–1: how many of its answers are in, but not read yet. */
  heard: number;
  /** When this is given, every leaf stays open and shows whom its answer named: `lit` of them you (gold), this many only
   * somebody else (blue), and the rest nobody (stone). */
  cold?: number;
}

export interface LightLook {
  /** 0 not here yet, 1 here. */
  on: number;
  /** That answer says your name. */
  you: 0 | 1;
  /** Between 0 and 1: a firefly on its way in. 1 (or nothing): it has reached its leaf and can't be seen any more. */
  landed?: number;
}

export interface TreeSpec {
  kind: "you" | "rival";
  /** Where it is right now, or null while it has no place. Read every frame. */
  spot: () => Spot | null;
  /** Changes when the tree moves house; it then glides instead of jumping. */
  place: unknown;
  pose: Pose;
  branches: BranchLook[];
  lights: LightLook[];
  seats: readonly LightSeat[];
  /** 0 leaves still folded, 1 in full leaf. */
  open: number;
  /** 0 not there yet, 1 fully grown out of the ground. */
  risen: number;
  /** How old the plant is: 0 a seed, 1 (or nothing) a full-grown tree. */
  age?: number;
  /** 0–1: how clearly the lines of equal height round its foot show. */
  rings?: number;
  /** 0–1: laid out like a plate in a book of plants: the crown spread towards you, so that no question's leaves hide
   * another's, and the roots short. */
  fan?: number;
  /** 0–1: how clearly the tree it could become shows behind it. */
  dream?: number;
  /** Further back (below 0) or nearer. */
  depth?: number;
  /** Grows out of the ground when it first appears, and lights up after that. */
  unfold?: boolean;
}

/** A live root from the tree to something on the page. */
export interface RootSpec {
  from: () => Point | null;
  to: () => Point | null;
  /** 0–1: how much of it has grown. */
  grown: number;
  /** Light runs faster while its card is pointed at. */
  lit: boolean;
  /** Which way it leaves the card. */
  side: "left" | "right" | "top" | "bottom";
  /** The light runs towards the tree instead of away from it. */
  inward?: boolean;
  /** How long the edge of the card is that it takes hold of, in pixels. */
  hold?: number;
  /** It arrives level and runs straight on, this many pixels to the right (below 0: to the left). It is then the card's own
   * top edge. */
  run?: () => number;
}

/** What the 3D drawing offers back to the page. */
export interface Drawing {
  paper(from: Point | null): void;
  /** Where the middle of a question's leaves is on the screen. */
  leafAt(key: string, branch: number): Point | null;
  /** The branch under a point. */
  pick(key: string, at: Point): number | null;
  /** A branch goes dark and drops its leaves, after `wait` seconds; later it has them again. */
  shed(key: string, branch: number, wait?: number): void;
  /** A gust, 0–1. */
  gust(strength: number): void;
  /** Draws one tree into a small canvas of its own. */
  portrait(canvas: HTMLCanvasElement, tree: Portrait): void;
  /** That small canvas has left the page. */
  forget(canvas: HTMLCanvasElement): void;
}

export interface Portrait {
  branches: BranchLook[];
  lights: LightLook[];
  seats: readonly LightSeat[];
  open: number;
  grown: number;
  age?: number;
  pose: Pose;
  /** Where its middle is and how big it is, as shares of the canvas. */
  at: Spot;
  time: number;
}

const trees = new Map<string, TreeSpec>();
const roots = new Map<string, RootSpec>();
const watchers = new Set<() => void>();
let paper: Paper = "forest";
let drawing: Drawing | null = null;
/** The last thing pressed: a new colour spreads from there. */
let pressed: Point | null = null;
/** A band of soil, in pixels from the top of the window, for pages that go underground. */
let ground: (() => Soil | null) | null = null;
/** Where the firefly that shows the way should be. */
let guide: (() => Perch | null) | null = null;

const tell = () => {
  for (const w of watchers) w();
};

export const stage = {
  trees: trees as ReadonlyMap<string, TreeSpec>,
  roots: roots as ReadonlyMap<string, RootSpec>,

  tree(key: string, spec: TreeSpec | null) {
    if (spec) trees.set(key, spec);
    else trees.delete(key);
  },
  root(key: string, spec: RootSpec | null) {
    if (spec) roots.set(key, spec);
    else roots.delete(key);
  },

  soil(read: (() => Soil | null) | null) {
    ground = read;
  },
  get ground(): Soil | null {
    return ground?.() ?? null;
  },

  /** Sends the guiding firefly somewhere on the page. Without this it stays with the plant. */
  guide(read: (() => Perch | null) | null) {
    guide = read;
  },
  get guided(): Perch | null {
    return guide?.() ?? null;
  },

  /** Changes the colour of the wall. The new one spreads from wherever was last pressed. */
  paper(next: Paper, from: Point | null = pressed) {
    if (paper === next && document.documentElement.dataset.paper === next) return;
    paper = next;
    document.documentElement.dataset.paper = next;
    drawing?.paper(from);
    stage.chrome();
    tell();
  },
  /** A phone's status bar takes the colour of the wall. */
  chrome() {
    const colour = getComputedStyle(document.documentElement).getPropertyValue(`--${paper}`).trim();
    if (colour) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colour);
  },
  get hung(): Paper {
    return paper;
  },

  get drawing(): Drawing | null {
    return drawing;
  },
  /** The 3D drawing has arrived (or gone); every flat tree steps aside (or comes back). */
  draw(next: Drawing | null) {
    drawing = next;
    document.documentElement.toggleAttribute("data-live", !!next);
    tell();
  },
  watch(w: () => void) {
    watchers.add(w);
    return () => {
      watchers.delete(w);
    };
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => (pressed = { x: e.clientX, y: e.clientY }), { capture: true, passive: true });
  window.addEventListener("keydown", () => (pressed = null), { capture: true, passive: true });
}

/** The 3D drawing while it is running, else null. */
export const useDrawing = () => useSyncExternalStore(stage.watch, () => drawing, () => null);
export const usePaper = () => useSyncExternalStore(stage.watch, () => paper, () => paper);
