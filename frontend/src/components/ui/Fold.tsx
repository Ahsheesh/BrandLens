import type { ReactNode } from "react";
import { DisclosureMark } from "./DisclosureMark";

/** A part of a page that stays folded until it is asked for. */
export function Fold({ title, count, open = false, small = false, children }: { title: ReactNode; count?: ReactNode; open?: boolean; small?: boolean; children: ReactNode }) {
  return (
    <details className={`fold${small ? " is-small" : ""}`} open={open || undefined}>
      <summary>
        <span className="fold-name">{title}</span>
        {count !== undefined && <span className="fold-count num">{count}</span>}
        <DisclosureMark open={false} />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
