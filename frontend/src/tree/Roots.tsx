// Live roots between the tree and cards on the page: the hub's four modules, and the AIs of a check. This only says where
// they go. In 3D they are part of the tree (three/Engine.ts): they grow out, hang, swing when you brush past, and carry
// light. FlatRoots.tsx draws them without 3D. On the hub each one ends as the top edge of its card.
import { useLayoutEffect } from "react";
import type { RefObject } from "react";
import { FULL } from "./plant";
import { stage } from "./stage";
import { footOf } from "./Tree";

export type Side = "left" | "right" | "top";

export interface RootTo {
  /** The card carries it as `data-root`. */
  id: string;
  /** The side of the card the root comes in on. */
  side: Side;
  /** "in": what runs along it runs towards the tree. */
  flow?: "in" | "out";
  /** busy: light keeps running. off: it has withered. */
  state?: "idle" | "busy" | "done" | "off";
  /** It arrives at the card's upper corner and runs on as its top edge. */
  edge?: boolean;
}

/** Where on the tree's box the trunk forks, as a share of its height. */
const FORKS = (FULL + 0.3) / (2 * FULL);

export function Roots({ area, to, active = null }: { area: RefObject<HTMLElement | null>; to: readonly RootTo[]; active?: string | null }) {
  useLayoutEffect(() => {
    const card = (id: string) => area.current?.querySelector<HTMLElement>(`[data-root="${id}"]`)?.getBoundingClientRect();
    const tree = () => area.current?.querySelector<HTMLElement>(".tree-box");
    const rows = Math.ceil(to.length / 2);
    to.forEach(({ id, side, state, flow, edge }, i) => {
      stage.root(`to-${id}`, {
        // Roots from the foot of the trunk to the cards below, lianas from its fork to the ones above.
        from: () => {
          const aside = side === "right" ? -0.012 : side === "left" ? 0.012 : 0;
          if (edge || rows < 2 || i > 1) return footOf(tree(), aside);
          const f = tree()?.getBoundingClientRect();
          return f?.width ? { x: f.left + f.width * (0.5 + aside), y: f.top + f.height * FORKS } : null;
        },
        to: () => {
          const c = card(id);
          if (!c?.width) return null;
          if (edge) return { x: side === "left" ? c.left : c.right, y: c.top - 1 };
          if (side === "top") return { x: c.left + c.width / 2, y: c.top + 5 };
          return { x: side === "left" ? c.left + 6 : c.right - 6, y: c.top + c.height * 0.5 };
        },
        grown: state === "off" ? 0 : 1,
        lit: active === id || state === "busy",
        side,
        inward: flow === "in",
        hold: 46,
        run: edge ? () => (side === "left" ? 1 : -1) * (card(id)?.width ?? 0) : undefined,
      });
    });
    return () => to.forEach(({ id }) => stage.root(`to-${id}`, null));
  }, [area, to, active]);

  return null;
}
