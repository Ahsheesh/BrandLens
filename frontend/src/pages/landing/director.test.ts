import { describe, expect, it } from "vitest";
import { CHAPTERS, chapterAt, poseAt, progressOf, restPose } from "./director";
import type { Marks } from "./director";

const VH = 1000;
const HEIGHTS = { top: 1000, ask: 2400, many: 2400, rivals: 2400, fix: 2400, again: 3200, end: 1000 };
const marks: Marks = {};
let top = 0;
for (const id of CHAPTERS) {
  marks[id] = { top, height: HEIGHTS[id] };
  top += HEIGHTS[id];
}
const at = (id: (typeof CHAPTERS)[number], p: number) => marks[id]!.top + p * (marks[id]!.height - VH);

describe("the scroll story", () => {
  it("shows the same picture at the same place", () => {
    expect(poseAt(marks, VH, 3210, false)).toEqual(poseAt(marks, VH, 3210, false));
  });

  it("changes without jumps", () => {
    let last = poseAt(marks, VH, 0, false);
    for (let y = 10; y <= top; y += 10) {
      const next = poseAt(marks, VH, y, false);
      expect(Math.abs(next.x - last.x)).toBeLessThan(0.06);
      expect(Math.abs(next.tilt - last.tilt)).toBeLessThan(0.08);
      last = next;
    }
  });

  it("parts the ring, raises the rival and outlines what is left, each in its own chapter", () => {
    expect(poseAt(marks, VH, at("many", 0.7), false).explode).toBe(1);
    expect(poseAt(marks, VH, at("rivals", 0.7), false)).toMatchObject({ explode: 0, rival: 1 });
    expect(poseAt(marks, VH, at("fix", 0.7), false)).toMatchObject({ rival: 0, open: 1 });
  });

  it("goes through the checks in order and ends on the latest", () => {
    expect(poseAt(marks, VH, at("again", 0.05), false).check).toBe(0);
    expect(poseAt(marks, VH, at("again", 0.48), false).check).toBe(2);
    expect(poseAt(marks, VH, at("again", 1), false).check).toBe(4);
  });

  it("keeps the ring centred on upright screens", () => {
    for (const id of CHAPTERS) expect(restPose(marks, VH, id, true).x).toBe(0);
  });

  it("knows which chapter is being read", () => {
    expect(chapterAt(marks, VH, 0)).toBe("top");
    expect(chapterAt(marks, VH, at("rivals", 0.5))).toBe("rivals");
    expect(progressOf(marks, VH, "ask", at("ask", 0.5))).toBeCloseTo(0.5);
  });
});
