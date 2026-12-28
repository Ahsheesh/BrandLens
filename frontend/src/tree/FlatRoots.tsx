// The live roots without 3D. A page tells the stage where each root starts and ends (stage.ts); the 3D reads that, and so
// does this: the same roots in the same places, drawn flat on the wall with a light running along each. Decoration only.
import { useLayoutEffect, useRef } from "react";
import { DRAW, onTick } from "./clock";
import { stage } from "./stage";
import type { Point, RootSpec } from "./stage";

const NS = "http://www.w3.org/2000/svg";
const f = (n: number) => n.toFixed(1);

/** Which way it comes out of a card. */
const OUT = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] } as const;

/** One of its three strands: it leaves the trunk, hangs, and comes in square to the card's edge, as in Engine.ts. */
export function strand(from: Point, to: Point, side: RootSpec["side"], hold: number, nth: -1 | 0 | 1): string {
  const [ox, oy] = OUT[side];
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  const twist = nth * Math.min(9, reach * 0.03);
  const end = { x: to.x + (oy ? (nth * hold) / 2 : 0), y: to.y + (oy ? 0 : (nth * hold) / 2) };
  const a = { x: from.x + (to.x - from.x) * 0.2 + twist, y: from.y + reach * 0.16 - twist };
  const b = { x: to.x + ox * reach * 0.44 - (oy ? twist : 0), y: to.y + oy * reach * 0.44 + (oy ? 0 : 0.17 * reach - twist) };
  return `M${f(from.x + nth * 2)} ${f(from.y)}C${f(a.x)} ${f(a.y)} ${f(b.x)} ${f(b.y)} ${f(end.x)} ${f(end.y)}`;
}

/** Back to front: a dark edge, the wood, a vein in it, and the light that runs. */
const LAYERS = ["edge", "wood", "vein", "bead"] as const;

function drawn(key: string, i: number): { group: SVGGElement; paths: SVGPathElement[]; was: string } {
  const group = document.createElementNS(NS, "g");
  group.dataset.key = key;
  group.style.setProperty("--i", String(i));
  const paths = LAYERS.flatMap((layer) =>
    ([-1, 1, 0] as const).map((nth) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", `flat-root-${layer}`);
      p.setAttribute("pathLength", "1");
      p.dataset.nth = String(nth);
      group.append(p);
      return p;
    }),
  );
  return { group, paths, was: "" };
}

export function FlatRoots() {
  const ref = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const svg = ref.current!;
    const soil = svg.querySelector("rect")!;
    const roots = new Map<string, ReturnType<typeof drawn>>();
    let ground = "";
    return onTick(() => {
      if (!stage.roots.size && !roots.size && !ground) return;
      const wall = svg.getBoundingClientRect();
      const here = (p: Point | null) => p && { x: p.x - wall.left, y: p.y - wall.top };

      const band = stage.ground;
      const now = band ? `${f(band.top - wall.top)} ${f(Math.max(0, band.bottom - band.top))}` : "";
      if (now !== ground) {
        ground = now;
        const [y, height] = now ? now.split(" ") : ["0", "0"];
        soil.setAttribute("y", y);
        soil.setAttribute("height", height);
      }

      for (const [key, r] of roots) if (!stage.roots.has(key)) {
        r.group.remove();
        roots.delete(key);
      }
      for (const [key, spec] of stage.roots) {
        let r = roots.get(key);
        if (!r) {
          roots.set(key, (r = drawn(key, roots.size)));
          svg.append(r.group);
        }
        const from = here(spec.from());
        const to = here(spec.to());
        const shown = !!from && !!to && spec.grown > 0.03;
        const next = shown ? `${strand(from, to, spec.side, spec.hold ?? 0, 0)} ${spec.grown.toFixed(3)} ${spec.lit} ${spec.inward}` : "";
        if (next === r.was) continue;
        r.was = next;
        r.group.setAttribute("class", `flat-root${shown ? "" : " is-gone"}${spec.lit ? " is-lit" : ""}${spec.inward ? " is-inward" : ""}${spec.grown > 0.96 ? " is-grown" : ""}`);
        if (!shown) continue;
        r.group.style.setProperty("--grown", spec.grown.toFixed(3));
        for (const p of r.paths) p.setAttribute("d", strand(from, to, spec.side, spec.hold ?? 0, Number(p.dataset.nth) as -1 | 0 | 1));
      }
    }, DRAW);
  }, []);

  return (
    <svg ref={ref} className="flat-roots" focusable="false">
      <rect className="flat-soil" width="100%" height="0" />
    </svg>
  );
}
