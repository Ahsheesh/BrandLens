import { describe, expect, it } from "vitest";
import { frontOf, linesOf } from "./FlatTree";
import { branchAngle, branchAt, FULL, GROUND, growTree, lightSeats, MOST_LIGHTS, treeOf } from "./shape";

const SIZES = [1, 2, 3, 5, 6, 8, 12, 17, 24, 40];

describe("the shape of a tree", () => {
  it("gives every question one strand, from the end of its root to the tip of its branch", () => {
    for (const n of SIZES) {
      const strands = treeOf(n).paths.filter((p) => p.rank === 0);
      expect(strands.map((p) => p.of)).toEqual(Array.from({ length: n }, (_, i) => i));
      for (const p of strands) {
        expect(p.reach[0]).toBe(-1);
        expect(p.reach.at(-1)).toBeCloseTo(1);
        expect(p.reach).toEqual([...p.reach].sort((a, b) => a - b));
      }
    }
  });

  it("holds only real numbers", () => {
    for (const n of SIZES) {
      const tree = growTree(n, 60);
      for (const p of tree.paths) expect([...p.at.flat(), ...p.thick, ...p.reach].every(Number.isFinite)).toBe(true);
      for (const l of tree.leaves) expect([...l.at, ...l.way, l.size].every(Number.isFinite)).toBe(true);
    }
  });

  it("keeps the crown inside its square and the roots down by the ground", () => {
    for (const n of SIZES) for (const p of treeOf(n).paths) for (const [i, [x, y]] of p.at.entries()) {
      expect(Math.abs(x)).toBeLessThan(FULL + 0.5);
      expect(y).toBeLessThan(FULL + 0.4);
      if (p.reach[i] < -0.5) expect(y).toBeLessThan(GROUND + 0.2);
    }
  });

  it("fans out from left to right, the way the arrow keys go", () => {
    for (const n of SIZES.slice(1)) {
      const angles = Array.from({ length: n }, (_, i) => branchAngle(i, n));
      expect(angles).toEqual([...angles].sort((a, b) => a - b));
      expect(angles[0]).toBeCloseTo(-angles[n - 1]);
    }
  });

  it("grows the same way every time", () => {
    expect(growTree(9, 30)).toEqual(growTree(9, 30));
  });

  it("finds the branch under a finger, and nothing where there is none", () => {
    const tree = treeOf(17);
    tree.trail.forEach((points, i) => {
      const [x, y] = points.at(-1)!;
      expect(branchAt(x, y, 17)).toBe(i);
    });
    expect(branchAt(0, -FULL * 2, 17)).toBeNull();
  });
});

describe("the lights on it", () => {
  it("is one per answer, on its own question's branch", () => {
    const seats = lightSeats(treeOf(4), [3, 0, 2, 6]);
    expect(seats.map((s) => s.of)).toEqual([0, 0, 0, 2, 2, 3, 3, 3, 3, 3, 3]);
    expect(seats.filter((s) => s.of === 3).map((s) => s.nth)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const s of seats) expect([...s.at, s.size, s.reach].every(Number.isFinite)).toBe(true);
  });

  it("shares lights between answers when there are too many to draw", () => {
    const seats = lightSeats(treeOf(20), new Array(20).fill(60));
    expect(seats.length).toBeLessThanOrEqual(MOST_LIGHTS);
    expect(new Set(seats.map((s) => s.of)).size).toBe(20);
  });
});

describe("the same tree in lines", () => {
  it("puts the end of the light on the line, further along the more it has climbed", () => {
    for (const n of SIZES) for (const line of linesOf(n)) {
      const low = line.at(frontOf(0.07));
      const high = line.at(frontOf(1));
      for (const p of [low, high]) expect([p.x, p.y, p.share].every(Number.isFinite)).toBe(true);
      expect(low.share).toBeLessThan(high.share);
      expect(high.share).toBeLessThanOrEqual(1);
    }
  });
});
