import type { CSSProperties, ReactNode } from "react";
import { useReducedMotion } from "../../settings/motion";
import { useReveal } from "./useReveal";

/** Rises into place the first time it scrolls into view. For things below the first screen. */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; /** Milliseconds to wait, for groups that arrive one after another. */ delay?: number; className?: string }) {
  const { ref, visible } = useReveal<HTMLDivElement>();
  const reduced = useReducedMotion();
  return (
    <div ref={ref} className={`reveal${visible ? "" : " is-waiting"} ${className}`} style={{ "--wait": delay && !reduced ? `${delay}ms` : undefined } as CSSProperties}>
      {children}
    </div>
  );
}
