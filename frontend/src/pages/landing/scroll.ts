// Smooth scrolling and where you are in the story. React hears only about changes it has to show.
import Lenis from "lenis";
import { useEffect, useRef, useState } from "react";
import { onTick, SCROLL } from "../../tree/clock";
import { prefersReducedMotion } from "../../settings/motion";
import { chapterOf, CHAPTERS, whereAt } from "./director";
import type { ChapterId, Marks, Where } from "./director";

/** Changes every frame. Plain and mutable on purpose. */
export const live = { vh: 1, /** Where the foot of the page starts. */ foot: Infinity, marks: {} as Marks, where: { id: "top", next: "ask", played: 0, turning: 0 } as Where, /** A hand is on the plant: it must not turn away from under it. */ held: false };

let lenis: Lenis | null = null;

function measure() {
  live.vh = window.innerHeight;
  const foot = document.querySelector(".foot")?.getBoundingClientRect();
  live.foot = foot ? foot.top + window.scrollY : Infinity;
  for (const id of CHAPTERS) {
    const el = document.getElementById(id);
    const pin = el?.querySelector<HTMLElement>(".pin");
    const spot = el?.querySelector<HTMLElement>("[data-story]");
    if (!el || !pin || !spot) continue;
    const box = el.getBoundingClientRect();
    const frame = pin.getBoundingClientRect();
    const s = spot.getBoundingClientRect();
    live.marks[id] = { top: box.top + window.scrollY, height: box.height, spot: { x: s.left + s.width / 2 - frame.left, y: s.bottom - frame.top, size: s.width } };
  }
}

/** Scrolls to a chapter, or part of the way through it. */
export function goTo(id: ChapterId, at = 0) {
  measure();
  const mark = live.marks[id];
  if (!mark) return;
  const y = Math.round(mark.top + at * Math.max(0, mark.height - live.vh));
  if (lenis) lenis.scrollTo(y, { duration: 1.5, easing: (t) => 1 - (1 - t) ** 4 });
  else window.scrollTo({ top: y });
}

/** Mount once. */
export function useScroll() {
  useEffect(() => {
    if (!prefersReducedMotion()) lenis = new Lenis({ lerp: 0.11, anchors: true });
    const stop = onTick((time) => {
      lenis?.raf(time * 1000);
      live.where = whereAt(live.marks, live.vh, window.scrollY);
    }, SCROLL);
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    measure();
    return () => {
      stop();
      observer.disconnect();
      window.removeEventListener("resize", measure);
      lenis?.destroy();
      lenis = null;
      Object.assign(live, { foot: Infinity, marks: {}, where: { id: "top", next: "ask", played: 0, turning: 0 } });
    };
  }, []);
}

/** A value read off the clock; the component redraws only when it changes. */
export function useLive<T extends string | number | boolean>(read: () => T): T {
  const [value, setValue] = useState(read);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => onTick(() => setValue(latest.current())), []);
  return value;
}

/** 0 before a chapter, 0–1 while it plays, 1 after. */
export function playedOf(id: ChapterId): number {
  const { where } = live;
  const at = CHAPTERS.indexOf(id);
  const now = CHAPTERS.indexOf(where.id);
  return now === at ? where.played : now > at ? 1 : 0;
}

export const useChapter = () => useLive(() => chapterOf(live.where) as string) as ChapterId;
