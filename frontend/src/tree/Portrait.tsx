// A tree in a picture of its own, for a card. The same 3D draws it as draws the one on the wall, and only while
// something in it moves. Without 3D it is the flat one.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { useReducedMotion } from "../settings/motion";
import { onTick } from "./clock";
import { FlatTree } from "./FlatTreeLater";
import { branchLooks, isAsleep, lightLooks, POSES, seatsOf } from "./looks";
import type { TreeModel } from "./model";
import { useDrawing } from "./stage";
import type { BranchLook, Pose } from "./stage";

const SHARPEST = 1.75;
/** Seconds it takes to grow, and between light climbing one branch and the next. */
const GROW = 1.5;
const AFTER = 0.04;

export function Portrait({
  model,
  branches: given,
  at = [0.5, 0.5],
  spread = 1,
  pose = POSES.card,
  label,
}: {
  model: TreeModel;
  /** Instead of the model's own branches. */
  branches?: BranchLook[];
  /** Where its middle is, as shares of the picture. */
  at?: readonly [number, number];
  /** From crown to roots, as a share of the picture's shorter side. */
  spread?: number;
  pose?: Pose;
  /** Leave out when the words beside it already say the same. */
  label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useDrawing();
  const calm = useReducedMotion();
  const seats = useMemo(() => seatsOf(model.branches), [model]);
  const lights = useMemo(() => lightLooks(model.branches, seats), [model, seats]);
  const branches = useMemo(() => given ?? branchLooks(model.branches), [given, model]);
  const open = isAsleep(model) && !given ? 0 : 1;

  const want = useRef({ branches, lights, seats, open, pose, at, spread });
  const stale = useRef(true);
  useLayoutEffect(() => {
    want.current = { branches, lights, seats, open, pose, at, spread };
    stale.current = true;
  });

  useEffect(() => {
    const el = canvas.current;
    if (!drawing || !el) return;
    const frame = el.closest<HTMLElement>("[data-portrait]") ?? el;
    let shown = false;
    let near = false;
    let age = 0;
    let time = 3;
    let opened = 0;
    const lean = { x: 0, y: 0, toX: 0, toY: 0 };
    let lit: number[] = [];
    let speed: number[] = [];

    const sizes = new ResizeObserver(() => {
      const sharp = Math.min(window.devicePixelRatio || 1, SHARPEST);
      el.width = Math.round(el.clientWidth * sharp);
      el.height = Math.round(el.clientHeight * sharp);
      stale.current = true;
    });
    sizes.observe(el);
    const sight = new IntersectionObserver(([e]) => (shown = e.isIntersecting), { threshold: 0.12 });
    sight.observe(el);
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const box = frame.getBoundingClientRect();
      near = true;
      lean.toX = (e.clientX - box.left) / box.width - 0.5;
      lean.toY = (e.clientY - box.top) / box.height - 0.5;
    };
    const leave = () => {
      near = false;
      lean.toX = lean.toY = 0;
    };
    frame.addEventListener("pointermove", move, { passive: true });
    frame.addEventListener("pointerleave", leave);

    const stop = onTick((_, dt) => {
      if (!shown || !el.width || !el.height) return;
      const w = want.current;
      const n = w.branches.length;
      if (lit.length !== n) {
        lit = new Array(n).fill(0);
        speed = new Array(n).fill(0);
      }
      const step = Math.min(dt, 1 / 30);
      let moving = stale.current || near;
      age += step;
      w.branches.forEach((p, i) => {
        const to = age > GROW * 0.7 + i * AFTER ? p.lit : 0;
        if (calm) lit[i] = p.lit;
        else {
          speed[i] += ((to - lit[i]) * 46 - speed[i] * 12) * step;
          lit[i] += speed[i] * step;
          if (Math.abs(p.lit - lit[i]) > 0.002 || Math.abs(speed[i]) > 0.01) moving = true;
        }
      });
      const k = calm ? 1 : 1 - Math.exp(-step * 5);
      opened += (w.open - opened) * k;
      lean.x += (lean.toX - lean.x) * k;
      lean.y += (lean.toY - lean.y) * k;
      const grown = calm ? 1 : 1 - (1 - Math.min(1, age / GROW)) ** 2.2;
      if (age < GROW || Math.abs(w.open - opened) > 0.002 || Math.abs(lean.toX - lean.x) + Math.abs(lean.toY - lean.y) > 0.004) moving = true;
      if (!moving) return;
      stale.current = false;
      if (!calm) time += step;
      drawing.portrait(el, {
        branches: w.branches.map((p, i) => ({ ...p, lit: Math.max(0, lit[i]) })),
        lights: w.lights,
        seats: w.seats,
        open: opened,
        grown,
        pose: calm ? w.pose : { yaw: w.pose.yaw + lean.x * 0.9, pitch: w.pose.pitch + lean.y * 0.12, roll: w.pose.roll },
        at: { x: w.at[0], y: w.at[1], size: (w.spread * Math.min(el.width, el.height)) / el.width },
        time,
      });
    });
    return () => {
      stop();
      sizes.disconnect();
      sight.disconnect();
      frame.removeEventListener("pointermove", move);
      frame.removeEventListener("pointerleave", leave);
      drawing.forget(el);
    };
  }, [drawing, calm]);

  return (
    <span className="portrait" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {drawing ? (
        <canvas ref={canvas} />
      ) : (
        <span className="portrait-flat" style={{ "--x": at[0], "--y": at[1], "--spread": spread } as CSSProperties}>
          <FlatTree branches={branches} lights={lights} seats={seats} open={open} size="large" />
        </span>
      )}
    </span>
  );
}
