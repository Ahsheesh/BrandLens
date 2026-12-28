import { useEffect, useRef } from "react";

const NATIVE = typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()");

/** How far down the page you are, as a line under the menu's current word. The browser draws it by itself where it can. */
export function ReadingLine() {
  const line = useRef<HTMLElement>(null);
  useEffect(() => {
    if (NATIVE) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      if (line.current) line.current.style.transform = `scaleX(${room > 0 ? Math.min(1, window.scrollY / room) : 1})`;
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <i ref={line} className={NATIVE ? "is-native" : undefined} aria-hidden="true" />;
}
