// Puts the story's plant on the stage: one plant for the whole page, moved and grown by the scroll, and the firefly that
// flies ahead of it. Without 3D each chapter shows its own flat one instead (Spot, below).
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { onTick, STORY } from "../../tree/clock";
import { FlatTree } from "../../tree/FlatTreeLater";
import { climb } from "../../tree/looks";
import { aroundOf, grow, plantOf, shapeFor } from "../../tree/plant";
import { stage, useDrawing } from "../../tree/stage";
import type { Point, TreeSpec, BranchLook } from "../../tree/stage";
import { useReducedMotion } from "../../settings/motion";
import { AGES, ageAt, boxAt, branchesAt, checkAt, holdAt, PAPERS, readAt, smooth, standOn } from "./director";
import type { ChapterId, Where } from "./director";
import { live, useChapter } from "./scroll";
import { ANSWERS, BRANCHES, CHECK_SCORES, FILLS, LIGHTS, QUESTIONS, READING, SEATS } from "./story";

const SCORES = CHECK_SCORES.map((c) => c.score);

/** The top of the window belongs to the bar. */
const BAR = 104;
/** How many answers are in the air at once. */
const FLYING = 9;

/** At what point of the reading each answer comes in. */
const TURN_OF = (() => {
  const at: number[] = [];
  READING.forEach((light, k) => (at[light] = k));
  return at;
})();

/** How far apart the ends of two branches are, 0 (the same one) to 1: news of an answer spreads through the plant this way. */
const APART = (() => {
  const plant = plantOf(QUESTIONS);
  const { tip } = grow(plant, AGES.top, shapeFor(plant));
  const far = BRANCHES.map((_, a) => BRANCHES.map((__, b) => Math.hypot(...[0, 1, 2].map((k) => tip[a * 3 + k] - tip[b * 3 + k]))));
  const most = Math.max(...far.flat());
  return far.map((row) => row.map((d) => d / most));
})();
/** Seconds the news takes from the branch that was asked to the far side of the plant. */
const SPREAD = 1.1;

/** What the first screen's plant looks like: open while the last answer named the shop, shut while it didn't. */
interface Mood {
  asked: number | null;
  /** Seconds since that question was asked. */
  since: number;
  /** Per branch, before the news reaches it. */
  before: number[];
}
const openNow = ({ asked, since, before }: Mood, i: number) => (asked === null ? 1 : since > 0.25 + SPREAD * APART[asked][i] ? (BRANCHES[asked].named ? 1 : 0) : before[i]);

function looksAt(w: Where, mood: Mood): BranchLook[] {
  const top = w.id === "top" && w.turning < 0.2 ? mood.asked : null;
  const ask = w.id === "ask" ? 1 - smooth(0, 0.3, w.turning) : w.next === "ask" ? smooth(0.6, 1, w.turning) : 0;
  return branchesAt(w, FILLS, ANSWERS).map((p, i) => ({
    ...p,
    lit: top !== null ? openNow(mood, i) : p.lit,
    whose: 0,
    shed: 0,
    heard: 0,
    focus: top !== null ? (i === top ? 1 : 0) : ask ? (i === 0 ? ask : -0.28 * ask) : 0,
  }));
}

const middleOf = (el: Element | null | undefined, x = 0.5, y = 0.5): Point | null => {
  const b = el?.getBoundingClientRect();
  return b?.width ? { x: b.left + b.width * x, y: b.top + b.height * y } : null;
};

/** Turned so far, a branch points at you and a little to the right, towards the words about it. */
const facing = (of: number, from: number) => {
  const goal = aroundOf(of) - 0.7;
  return goal + Math.round((from - goal) / (2 * Math.PI)) * 2 * Math.PI;
};

/** Where the firefly that shows the way should be: at whatever the chapter is about. */
function guideAt(w: Where, chosen: number | null): Point | null {
  const leaf = (of: number) => stage.drawing?.leafAt("you", of) ?? null;
  const id = w.turning > 0.3 ? w.next : w.id;
  const played = w.turning > 0.3 ? 0 : w.played;
  if (id === "top" || id === "ask") {
    // It brings the question: on the line between the words and their branch.
    const line = id === "top" && chosen === null ? null : document.querySelector(`.ch-${id} .slip`)?.getBoundingClientRect();
    const at = leaf(id === "ask" ? 0 : (chosen ?? 1));
    return line && at && line.left > at.x + 60 ? { x: line.left - (id === "ask" ? 44 : 64), y: line.top - 6 } : at && { x: at.x + 60, y: at.y - 60 };
  }
  if (id === "many") {
    const read = Math.min(ANSWERS - 1, Math.floor(readAt(w, ANSWERS)));
    return read < 1 ? null : leaf(SEATS[READING[read]].of);
  }
  if (id === "roots") return played > 0.5 ? middleOf(document.querySelector(".pages .is-gold"), 0.5, -0.3) : null;
  return id === "fix" ? leaf(0) : null;
}

export function StoryTree({ chosen }: { chosen: number | null }) {
  const calm = useReducedMotion();
  const picked = useRef(chosen);
  picked.current = chosen;
  const mood = useRef<Mood>({ asked: null, since: 0, before: [] });
  const chapter = useChapter();

  useEffect(() => {
    // The new colour spreads from behind the plant.
    const spot = live.marks[chapter]?.spot;
    stage.paper(PAPERS[chapter], spot ? { x: spot.x, y: Math.min(window.innerHeight, spot.y) } : null);
  }, [chapter]);

  useLayoutEffect(() => {
    const now = (): Where => (calm ? { ...live.where, id: live.where.turning > 0.5 ? live.where.next : live.where.id, turning: 0 } : live.where);
    const w = now();
    const tree: TreeSpec = {
      kind: "you",
      spot: () => {
        const box = boxAt(live.marks, now(), SCORES);
        return box && standOn(box, live.foot - window.scrollY, BAR);
      },
      place: "story",
      pose: holdAt(w),
      branches: looksAt(w, mood.current),
      lights: LIGHTS.map((f) => ({ ...f, landed: 1 })),
      seats: SEATS,
      open: 1,
      risen: 1,
      age: ageAt(w, SCORES),
      rings: 0,
      unfold: window.scrollY < 40,
    };
    /** How far the first screen has turned the plant to show a branch, and how fast it is turning. */
    let turn = 0;
    let speed = 0;
    stage.tree("you", tree);
    stage.guide(() => guideAt(now(), picked.current));
    const stop = onTick((_, dt) => {
      const at = now();
      const pose = holdAt(at);
      const shown = picked.current;
      const m = mood.current;
      if (m.asked !== shown) mood.current = { asked: shown, since: calm ? 9 : 0, before: BRANCHES.map((_, i) => openNow(m, i)) };
      else m.since += dt;
      const goal = at.id !== "top" || at.turning > 0.1 ? 0 : shown === null || live.held ? turn : facing(shown, turn + pose.yaw) - pose.yaw;
      if (calm) turn = goal;
      else for (let half = 0; half < 2; half++) {
        speed += ((goal - turn) * 7 - speed * 5.2) * (dt / 2);
        turn += speed * (dt / 2);
      }
      tree.pose = { ...pose, yaw: pose.yaw + turn };
      tree.rings = at.id === "top" ? smooth(0.3, 0.9, at.turning) : 1;
      tree.age = ageAt(at, SCORES);
      tree.branches = looksAt(at, mood.current);
      const read = readAt(at, ANSWERS + FLYING);
      tree.lights.forEach((f, i) => {
        // Every answer flies in as a firefly and goes to its question's branch.
        const landed = Math.min(1, Math.max(0, (read - TURN_OF[i]) / FLYING));
        f.landed = landed * landed * (3 - 2 * landed);
        f.on = landed > 0.02 && landed < 1 ? 1 : 0;
        f.you = LIGHTS[i].you;
      });
    }, STORY);
    return () => {
      stop();
      stage.tree("you", null);
      stage.guide(null);
    };
  }, [calm]);
  return null;
}

/** Where a chapter's plant stands: on the lower edge of this box, as tall as the box. With no 3D it is drawn right here. */
export function Spot({ id, branches }: { id: ChapterId; branches: readonly number[] }) {
  const drawing = useDrawing();
  const looks = useMemo<BranchLook[]>(
    () => branches.map((fill) => ({ lit: id === "top" || id === "end" ? 1 : climb(fill), whose: 0, focus: 0, shed: 0, hope: id === "fix" && !fill ? 1 : 0, heard: 0 })),
    [id, branches],
  );
  return (
    <span className="spot" data-story aria-hidden="true">
      {!drawing && <FlatTree branches={looks} size="large" />}
    </span>
  );
}

export { checkAt };
