// One clock for everything that redraws by the frame, so scrolling, the story and the picture never disagree about
// what time it is. It stops when nobody is listening.
export type Tick = (time: number, dt: number) => void;

/** Who goes first within a frame. */
export const SCROLL = 0;
export const STORY = 1;
export const DRAW = 9;

const ticks: { tick: Tick; at: number }[] = [];
let frame = 0;
let before = 0;

function loop(now: number) {
  frame = requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  for (const t of [...ticks]) t.tick(now / 1000, dt);
}

export function onTick(tick: Tick, at = STORY): () => void {
  const entry = { tick, at };
  ticks.push(entry);
  ticks.sort((a, b) => a.at - b.at);
  if (!frame) {
    before = performance.now();
    frame = requestAnimationFrame(loop);
  }
  return () => {
    ticks.splice(ticks.indexOf(entry), 1);
    if (!ticks.length) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}
