/* oxlint-disable react/only-export-components -- toast() and its host belong together */
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

// One short message at the bottom of the screen; a new one replaces the old. It waits while the
// pointer or the keyboard is on it, and can be swiped away.

const EVENT = "bv-toast";
const SWIPE_AWAY_PX = 60;

export interface ToastAction {
  label: string;
  run: () => void;
}

interface Message {
  text: string;
  action?: ToastAction;
  id: number;
}

/** Long enough to read, and longer when there is something to press. */
const showFor = (m: Message) => (m.action ? 8000 : Math.min(7000, 2200 + m.text.length * 40));

export function toast(message: string, action?: ToastAction) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { text: message, action } }));
}

export function Toaster() {
  const [msg, setMsg] = useState<Message | null>(null);
  const [held, setHeld] = useState(false);
  const from = useRef<number | null>(null);

  useEffect(() => {
    let n = 0;
    const onToast = (e: Event) => {
      setHeld(false);
      setMsg({ ...(e as CustomEvent<Omit<Message, "id">>).detail, id: ++n });
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  useEffect(() => {
    if (!msg || held) return;
    const timer = window.setTimeout(() => setMsg(null), showFor(msg));
    return () => window.clearTimeout(timer);
  }, [msg, held]);

  const swipe = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (from.current !== null) e.currentTarget.style.setProperty("--swipe", `${e.clientX - from.current}px`);
  };
  const release = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (from.current !== null && Math.abs(e.clientX - from.current) > SWIPE_AWAY_PX) setMsg(null);
    else e.currentTarget.style.removeProperty("--swipe");
    from.current = null;
  };

  return (
    <div className="toast-region" role="status" aria-live="polite">
      {msg && (
        <div
          className={`tst${msg.action ? " has-action" : ""}`}
          key={msg.id}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          onPointerDown={(e) => {
            if ((e.target as Element).closest("button")) return;
            from.current = e.clientX;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={swipe}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <span>{msg.text}</span>
          {msg.action && (
            <button
              type="button"
              className="btn btn-small btn-secondary"
              onClick={() => {
                msg.action?.run();
                setMsg(null);
              }}
            >
              {msg.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
