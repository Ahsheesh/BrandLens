// Somebody else's tree: the same kind, in cold light. The more answers name them, the further their light has climbed.
import { useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { FlatTree } from "./FlatTreeLater";
import { climb, seatsFor } from "./looks";
import { standing } from "./plant";
import { stage, useDrawing } from "./stage";
import type { BranchLook } from "./stage";
import { spotOf } from "./Tree";

const theirs = (fills: readonly number[]): BranchLook[] => fills.map((f) => ({ lit: climb(f), whose: 1, focus: 0, shed: 0, hope: 0, heard: 0 }));

/** `fills`: how often each question's answers name them, so their tree is as true as yours. */
export function RivalTree({ id, fills, risen = 1, age = 1, stands = false, depth = 0, className = "", style }: { id: string; fills: readonly number[]; /** 0 not there yet, 1 fully grown. */ risen?: number; /** How big it has grown, 0–1. */ age?: number; /** It stands on the lower edge of its box and is as tall as the box. Else the box is the square it is drawn in. */ stands?: boolean; depth?: number; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement>(null);
  const drawing = useDrawing();
  const branches = useMemo(() => theirs(fills), [fills]);
  const seats = useMemo(() => seatsFor(fills.map(() => 3)), [fills]);
  const lights = useMemo(() => seats.map((s) => ({ on: s.nth < Math.round(fills[s.of] * 3) ? 1 : 0, you: 1 as const })), [seats, fills]);
  useLayoutEffect(() => {
    // Each of them stands a little differently.
    const seed = id.length * 1.7 + id.charCodeAt(0);
    const spot = () => {
      const s = spotOf(box.current);
      return s && stands ? standing({ ...s, y: s.y + s.size / 2 }, age) : s;
    };
    stage.tree(`rival-${id}`, { kind: "rival", spot, place: box, pose: { yaw: Math.PI + Math.sin(seed) * 0.5, pitch: 0.05, roll: 0 }, branches, lights, seats, open: 1, risen, age, depth });
  }, [id, branches, lights, seats, risen, age, stands, depth]);
  useLayoutEffect(() => () => stage.tree(`rival-${id}`, null), [id]);
  return (
    <span ref={box} className={className} style={style} data-risen={risen > 0 || undefined} aria-hidden="true">
      {!drawing && <FlatTree branches={branches} size="large" />}
    </span>
  );
}

/** The same, small and flat, for lists. */
export function MiniRival({ fills }: { fills: readonly number[] }) {
  const branches = useMemo(() => theirs(fills), [fills]);
  return (
    <span className="mini-tree" aria-hidden="true">
      <FlatTree branches={branches} />
    </span>
  );
}
