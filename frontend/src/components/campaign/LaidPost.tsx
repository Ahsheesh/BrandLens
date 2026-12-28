// The post, laid on the wall's paper: the arrows (or a swipe) turn to the next app's, and pressing the words or the
// picture takes you to where they are changed.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { useRef } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../settings/motion";

/** How far (px) or how fast (px/s) a drag has to go to turn to the next post. */
const SWIPE_PX = 70;
const SWIPE_SPEED = 450;

export function LaidPost({
  name,
  index,
  total,
  off,
  onStep,
  onWords,
  onPicture,
  children,
}: {
  /** The app showing. */
  name: string;
  index: number;
  total: number;
  /** This post won't go out. */
  off: boolean;
  onStep: (by: 1 | -1) => void;
  onWords: () => void;
  onPicture: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const reduced = useReducedMotion();
  const dragged = useRef(false);

  const press = (e: MouseEvent) => {
    if (dragged.current) return;
    const el = e.target as HTMLElement;
    if (el.closest("button, a")) return;
    if (el.closest(".pv-text, .pv-caption, .pv-wa-bubble p")) onWords();
    else if (el.closest(".pv-media")) onPicture();
  };

  return (
    <>
      <div className="wall-post">
        <button type="button" className="icon-btn" disabled={index <= 0} aria-label={t("board.campaign.phone.prev")} onClick={() => onStep(-1)}>
          <ChevronLeft size={24} aria-hidden="true" />
        </button>
        {/* The keyboard way to the same two things is the form on the sheet. */}
        <motion.div
          key={index}
          role="group"
          aria-label={name}
          tabIndex={0}
          className="laid"
          onClick={press}
          drag={reduced ? false : "x"}
          dragDirectionLock
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.35}
          onDragStart={() => {
            dragged.current = true;
          }}
          onDragEnd={(_, { offset, velocity }) => {
            window.setTimeout(() => (dragged.current = false), 0);
            if (Math.abs(offset.x) < SWIPE_PX && Math.abs(velocity.x) < SWIPE_SPEED) return;
            const by = offset.x < 0 ? 1 : -1;
            if (index + by >= 0 && index + by < total) onStep(by);
          }}
        >
          {off && <p className="laid-off">{t("board.campaign.where.off")}</p>}
          {children}
        </motion.div>
        <button type="button" className="icon-btn" disabled={index >= total - 1} aria-label={t("board.campaign.phone.next")} onClick={() => onStep(1)}>
          <ChevronRight size={24} aria-hidden="true" />
        </button>
      </div>
      <p className="wall-note">{t("board.campaign.phone.tip")}</p>
    </>
  );
}
