// Publishing can't be undone, so the button has to be held. Mouse, touch and keyboard all hold it;
// a screen reader's click (which can't hold) asks for a second press instead.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/** As long as --dur-hold. */
const HOLD_MS = 900;
const SECOND_PRESS_MS = 6000;

export function HoldButton({ onConfirm, disabled, busy, className, hint, again, children }: { onConfirm: () => void; disabled?: boolean; busy?: boolean; className?: string; hint: string; again: string; children: ReactNode }) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const timer = useRef<number>(0);
  const held = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const start = () => {
    if (disabled || busy || holding) return;
    held.current = true;
    setHolding(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const stop = () => {
    if (!holding) return;
    window.clearTimeout(timer.current);
    setHolding(false);
  };

  return (
    <span className="hold">
      <button
        type="button"
        className={`${className ?? ""}${holding ? " is-holding" : ""}`}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        onPointerDown={(e) => e.button === 0 && start()}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            start();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            stop();
          }
        }}
        onClick={(e) => {
          // A real pointer or key press was already handled above.
          if (held.current || e.detail !== 0 || disabled || busy) {
            held.current = false;
            return;
          }
          if (armed) {
            setArmed(false);
            onConfirm();
          } else {
            setArmed(true);
            timer.current = window.setTimeout(() => setArmed(false), SECOND_PRESS_MS);
          }
        }}
      >
        {children}
        {/* The same words in the other colours, uncovered from the left while it is held. */}
        <span className="hold-fill" aria-hidden="true">
          {children}
        </span>
      </button>
      <span className="hold-hint" role="status">
        {armed ? again : hint}
      </span>
    </span>
  );
}
