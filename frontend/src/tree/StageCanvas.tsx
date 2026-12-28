// The wall behind the whole app, and the 3D drawing on it once that has loaded. One canvas for every page, so the tree
// never starts again: it walks from where the last page had it to where the next one wants it.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "../settings/motion";
import { DRAW, onTick } from "./clock";
import { FlatRoots } from "./FlatRoots";
import { stage, useDrawing } from "./stage";
import type { Engine } from "./three/Engine";

/** `?3d=on` draws even without a graphics card, `?3d=off` never does. Kept for the rest of the visit. */
function wish(): "on" | "off" | null {
  try {
    const asked = new URLSearchParams(window.location.search).get("3d");
    if (asked === "on" || asked === "off") sessionStorage.setItem("bv.3d", asked);
    const kept = sessionStorage.getItem("bv.3d");
    return kept === "on" || kept === "off" ? kept : null;
  } catch {
    return null;
  }
}

/** Not on a device that asked to save data or has very little memory. */
function able(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return !nav.connection?.saveData && (nav.deviceMemory ?? 8) >= 2;
}

const wanted = () => {
  const asked = wish();
  return asked === "on" || (asked !== "off" && able());
};

const LATE_MS = 4000;
const soon = (on: boolean) => document.documentElement.toggleAttribute("data-soon", on);

export function StageCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const drawing = useDrawing();
  const calm = useReducedMotion();
  const calmNow = useRef(calm);

  useEffect(() => {
    calmNow.current = calm;
    engine.current?.calm(calm);
  }, [calm]);

  // Nobody should see the flat tree turn into the real one: it stays behind the curtain until the 3D is there, isn't
  // coming, or takes too long.
  useLayoutEffect(() => {
    if (!wanted()) return;
    soon(true);
    const late = window.setTimeout(() => soon(false), LATE_MS);
    return () => {
      window.clearTimeout(late);
      soon(false);
    };
  }, []);

  useEffect(() => {
    if (!wanted()) return;
    const asked = wish();
    const canvas = ref.current!;
    let gone = false;
    let undo = () => {};

    const giveUp = () => {
      undo();
      undo = () => {};
      stage.draw(null);
      engine.current = null;
    };

    const start = async () => {
      const { Engine } = await import("./three/Engine");
      if (gone) return;
      let made: Engine;
      try {
        made = new Engine(canvas, { forced: asked === "on", calm: calmNow.current, onGiveUp: giveUp });
      } catch {
        return soon(false);
      }
      const sizes = new ResizeObserver(() => made.resize());
      sizes.observe(canvas);
      const last = { x: 0, y: 0 };
      const move = (e: globalThis.PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        made.point({ x: e.clientX, y: e.clientY });
        made.brush({ x: e.clientX, y: e.clientY }, { x: e.clientX - last.x, y: e.clientY - last.y });
        last.x = e.clientX;
        last.y = e.clientY;
      };
      const leave = () => made.point(null);
      const lost = (e: Event) => {
        e.preventDefault();
        giveUp();
      };
      window.addEventListener("pointermove", move, { passive: true });
      document.documentElement.addEventListener("pointerleave", leave);
      canvas.addEventListener("webglcontextlost", lost);
      let stop = () => {};
      undo = () => {
        stop();
        sizes.disconnect();
        window.removeEventListener("pointermove", move);
        document.documentElement.removeEventListener("pointerleave", leave);
        canvas.removeEventListener("webglcontextlost", lost);
        made.dispose();
      };
      // One frame off the screen, so everything is built before it is shown.
      made.draw(performance.now() / 1000, 0.016);
      await made.warmUp();
      if (gone) return undo();
      engine.current = made;
      if (import.meta.env.DEV) Object.assign(window, { __engine: made });
      stop = onTick((time, dt) => made.draw(time, dt), DRAW);
      requestAnimationFrame(() => stage.draw(made));
    };
    // The words come first.
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 120));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const waiting = idle(() => void start().catch(() => soon(false)), { timeout: 900 });
    return () => {
      gone = true;
      cancel(waiting);
      undo();
      stage.draw(null);
      engine.current = null;
    };
  }, []);

  return (
    <div className="wall" aria-hidden="true">
      <canvas ref={ref} />
      {!drawing && <FlatRoots />}
    </div>
  );
}
