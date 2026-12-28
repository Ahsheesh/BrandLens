// The same tree, small and still: lists, cards, past checks, waiting pages.
import { useMemo } from "react";
import type { ReactNode } from "react";
import { FlatTree } from "./FlatTreeLater";
import type { FlatSize } from "./FlatTree";
import { branchLooks, isAsleep, lightLooks, seatsOf } from "./looks";
import type { TreeModel } from "./model";

export function MiniTree({
  model,
  label,
  highlight,
  open = false,
  waiting = false,
  size = "small",
  withRival = false,
  className = "",
  children,
}: {
  model: TreeModel;
  /** Leave out when the words beside it already say the same. */
  label?: string;
  highlight?: ReadonlySet<number> | null;
  /** Light runs along the highlighted branches that are still dark. */
  open?: boolean;
  /** Light climbs its branches one after another while something loads. */
  waiting?: boolean;
  size?: FlatSize;
  withRival?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const drawn = useMemo(() => {
    const seats = size === "large" ? seatsOf(model.branches) : undefined;
    const branches = branchLooks(model.branches, { highlight, outline: open, withRival });
    return { seats, lights: seats && lightLooks(model.branches, seats), branches: waiting ? branches.map((b) => ({ ...b, lit: 1 })) : branches };
  }, [model, highlight, open, waiting, size, withRival]);
  return (
    <span className={`mini-tree${waiting ? " is-waiting" : ""} ${className}`}>
      <FlatTree {...drawn} size={size} open={!waiting && isAsleep(model) ? 0 : 1} label={label} />
      {children && <span className="mini-tree-words">{children}</span>}
    </span>
  );
}
