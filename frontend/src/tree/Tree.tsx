// The tree you can touch. A branch is a question your customers ask: point at one, drag across them, or use the arrow
// keys. This box only says where the tree stands and answers to hands; three/Engine.ts draws it, or FlatTree does.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useReducedMotion } from "../settings/motion";
import { FlatTree } from "./FlatTree";
import { branchLooks, isAsleep, lightLooks, POSES, seatsOf } from "./looks";
import type { TreeModel } from "./model";
import { FOOT, FULL } from "./plant";
import { branchAt } from "./shape";
import { stage, useDrawing } from "./stage";
import type { Point, Pose, Spot } from "./stage";

const TOUR_MS = 3200;
/** After you let go, the tree waits this long before it goes back to its own words. */
const LET_GO_MS = 260;
const RESUME_MS = 5000;

/** Trees that have already grown once in this visit. */
const seen = new Set<string>();

export interface TreeProps {
  model: TreeModel;
  /** What it shows, for a screen reader. */
  label: string;
  /** The words for one branch, read out while moving through them. Without it the tree is a picture. */
  valueText?: (i: number) => string;
  onOpen?: (i: number) => void;
  onChoose?: (i: number | null) => void;
  /** The branch the page itself is about; hands can still wander from it. */
  current?: number | null;
  /** Branches to bring forward while the rest step back. */
  highlight?: ReadonlySet<number> | null;
  /** Light runs along the highlighted branches that are still dark: nobody has said your name there yet. */
  open?: boolean;
  withRival?: boolean;
  /** Branches that have withered, and ones that could still light up, shown without bringing them forward. */
  shed?: ReadonlySet<number> | null;
  hoped?: ReadonlySet<number> | null;
  /** Grows out of the ground the first time it is seen, once per key. */
  unfold?: string;
  /** Goes round these branches by itself until someone takes over. */
  tour?: readonly number[];
  pose?: Pose;
  /** How old it is, 0–1: a score of 100 is a full-grown tree. */
  age?: number;
  /** 0–1: how clearly the tree it could become shows behind it. */
  dream?: number;
  /** Every leaf open, in the colour of its answer, and the crown spread out so that each question can be seen. */
  counted?: boolean;
  /** Its name on the stage: the tree called "you" is the same one on every page. */
  name?: string;
  className?: string;
  children?: ReactNode;
}

export function spotOf(el: HTMLElement | null): Spot | null {
  if (!el) return null;
  const box = el.getBoundingClientRect();
  return box.width ? { x: box.left + box.width / 2, y: box.top + box.height / 2, size: box.width } : null;
}

/** Where the trunk of the tree in this box meets the ground; `aside` is a step to the left or right of it. */
export function footOf(el: Element | null | undefined, aside = 0): Point | null {
  const box = el?.getBoundingClientRect();
  return box?.width ? { x: box.left + box.width * (0.5 + aside), y: box.top + box.height * (FOOT + 0.006) } : null;
}

export function Tree({ model, label, valueText, onOpen, onChoose, current = null, highlight = null, open = false, withRival = false, shed = null, hoped = null, unfold, tour, pose = POSES.beside, age = 1, dream = 0, counted = false, name = "you", className = "", children }: TreeProps) {
  const reduced = useReducedMotion();
  const drawing = useDrawing();
  const box = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [opening] = useState(() => !!unfold && !seen.has(unfold));
  const letGo = useRef(0);
  const heldUntil = useRef(0);
  const touched = useRef<number | null>(null);
  const n = model.branches.length;
  const live = !!valueText;
  const at = live && chosen !== null && chosen < n ? chosen : current;

  const seats = useMemo(() => seatsOf(model.branches), [model]);
  const lights = useMemo(() => lightLooks(model.branches, seats), [model, seats]);
  const branches = useMemo(() => branchLooks(model.branches, { chosen: at, highlight, outline: open, withRival, shed, hoped, counted }), [model, at, highlight, open, withRival, shed, hoped, counted]);
  const asleep = isAsleep(model);

  const [place] = useState(() => ({}));
  useLayoutEffect(() => {
    stage.tree(name, { kind: "you", spot: () => spotOf(box.current), place, pose, branches, lights, seats, open: asleep ? 0 : 1, risen: 1, age, dream, fan: counted ? 1 : 0, rings: counted ? 0 : 1, unfold: opening });
  }, [name, place, pose, branches, lights, seats, asleep, opening, age, dream, counted]);
  useLayoutEffect(() => () => stage.tree(name, null), [name]);
  useEffect(() => {
    if (unfold) seen.add(unfold);
  }, [unfold]);

  const was = useRef<number | null>(null);
  const choose = useCallback(
    (i: number | null) => {
      if (was.current === i) return;
      was.current = i;
      setChosen(i);
      onChoose?.(i);
    },
    [onChoose],
  );

  // It shows itself round while nobody is touching it.
  const stop = useRef(0);
  const tourKey = tour?.join() ?? "";
  useEffect(() => {
    if (!tourKey || reduced) return;
    const stops = tourKey.split(",").map(Number);
    const next = () => {
      if (!document.hidden && performance.now() >= heldUntil.current) choose(stops[stop.current++ % stops.length]);
    };
    const first = setTimeout(next, 1400);
    const timer = setInterval(next, TOUR_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [tourKey, reduced, choose]);

  useEffect(() => () => clearTimeout(letGo.current), []);

  const hold = () => {
    clearTimeout(letGo.current);
    heldUntil.current = performance.now() + RESUME_MS;
  };

  const under = (e: PointerEvent): number | null => {
    const p = { x: e.clientX, y: e.clientY };
    if (stage.drawing) return stage.drawing.pick(name, p);
    const spot = spotOf(box.current);
    return spot && branchAt(((p.x - spot.x) / spot.size) * 2 * FULL, ((spot.y - p.y) / spot.size) * 2 * FULL, n);
  };

  const leave = () => {
    clearTimeout(letGo.current);
    letGo.current = window.setTimeout(() => choose(null), LET_GO_MS);
  };

  const onMove = (e: PointerEvent) => {
    if (!live || (e.pointerType !== "mouse" && !(e.buttons & 1))) return;
    const i = under(e);
    if (i === null) return leave();
    hold();
    if (i !== chosen) {
      if (e.pointerType !== "mouse") navigator.vibrate?.(4);
      choose(i);
    }
  };

  const onDown = (e: PointerEvent) => {
    if (!live) return;
    hold();
    const i = under(e);
    touched.current = i !== null && i === chosen ? i : null;
    if (i !== null && e.pointerType !== "mouse") choose(i);
  };

  const onUp = (e: PointerEvent) => {
    if (!live || e.pointerType === "mouse") return;
    // A second tap on the same branch opens it; the first one only tells you about it.
    if (touched.current !== null && under(e) === touched.current) onOpen?.(touched.current);
    touched.current = null;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    const from = at ?? (back ? 0 : -1);
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? (from + 1) % n : back ? (from - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to !== null) {
      e.preventDefault();
      hold();
      choose(to);
    } else if ((e.key === "Enter" || e.key === " ") && at !== null && onOpen) {
      e.preventDefault();
      onOpen(at);
    } else if (e.key === "Escape" && chosen !== null) choose(null);
  };

  return (
    <div className={`tree${live ? " is-live" : ""}${at !== null ? " is-talking" : ""} ${className}`} onPointerLeave={live ? leave : undefined}>
      <div
        ref={box}
        className="tree-box"
        {...(live
          ? {
              role: "slider",
              tabIndex: 0,
              "aria-label": label,
              "aria-valuemin": 1,
              "aria-valuemax": Math.max(1, n),
              "aria-valuenow": (at ?? 0) + 1,
              "aria-valuetext": n ? valueText!(at ?? 0) : undefined,
              onKeyDown: onKey,
              onBlur: leave,
              onPointerMove: onMove,
              onPointerDown: onDown,
              onPointerUp: onUp,
              onClick: (e: React.MouseEvent) => {
                if ((e.nativeEvent as unknown as PointerEvent).pointerType === "mouse" && chosen !== null) onOpen?.(chosen);
              },
            }
          : { role: "img", "aria-label": label })}
      >
        {!drawing && <FlatTree branches={branches} lights={lights} seats={seats} open={asleep ? 0 : 1} size="large" className={opening ? "is-unfolding" : ""} />}
      </div>
      {children}
    </div>
  );
}
