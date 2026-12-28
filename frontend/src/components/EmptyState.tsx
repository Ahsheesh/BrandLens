import type { ReactNode } from "react";
import { FlatTree } from "../tree/FlatTreeLater";
import { blankTree } from "../tree/model";
import { Portrait } from "../tree/Portrait";
import type { BranchLook } from "../tree/stage";
import "../styles/blank.css";

/** Which state the little tree is in; pass your own ReactNode for anything else. */
export type EmptyStateIcon = "empty" | "search" | "error" | "chart" | "compass";

const N = 11;
const ANY = blankTree(N);
const branch = (lit: number, hope = 0, focus = 0): BranchLook => ({ lit, whose: 0, focus, shed: 0, hope, heard: 0 });
/** Nothing yet: light runs up every branch and finds nothing. Failed: almost all of them have gone out. */
const LOOKS: Record<EmptyStateIcon, BranchLook[]> = {
  empty: Array.from({ length: N }, () => branch(0, 1)),
  chart: Array.from({ length: N }, (_, i) => (i === 1 ? branch(1) : branch(0, 1))),
  search: Array.from({ length: N }, (_, i) => branch(0.85, 0, i === 2 ? 1 : -0.2)),
  error: Array.from({ length: N }, (_, i) => branch(i === 3 || i === 4 || i === 7 ? 0.8 : 0)),
  compass: Array.from({ length: N }, (_, i) => branch(i === 6 ? 1 : 0)),
};
const isLook = (icon: unknown): icon is EmptyStateIcon => typeof icon === "string" && icon in LOOKS;

/**
 * The one empty / error state used across pages and modules: a tree in the right mood, a title, a line of body text and
 * up to two actions (pass ready-made links or buttons: `primary` is the main way forward, `secondary` an alternative).
 * `compact` puts it on one line for use inside an existing panel. `role="alert"` for failures the user should hear about
 * at once; `"status"` for quiet updates.
 */
export function EmptyState({
  icon = "empty",
  title,
  body,
  primary,
  secondary,
  children,
  as: Heading = "h2",
  tone = "neutral",
  compact = false,
  role,
  className = "",
}: {
  icon?: EmptyStateIcon | ReactNode;
  title: ReactNode;
  body?: ReactNode;
  primary?: ReactNode;
  secondary?: ReactNode;
  /** Extra content under the body (e.g. a technical-details disclosure). */
  children?: ReactNode;
  /** The title's element: a heading at the right outline level, or "p" inside a small panel. */
  as?: "h1" | "h2" | "h3" | "p";
  tone?: "neutral" | "error";
  compact?: boolean;
  role?: "status" | "alert";
  className?: string;
}) {
  const cls = ["blank", compact ? "is-compact" : "", tone === "error" ? "is-error" : "", className].filter(Boolean).join(" ");
  return (
    <div className={cls} role={role}>
      <span className="blank-art" aria-hidden="true">
        {!isLook(icon) ? icon : compact ? <FlatTree branches={LOOKS[icon]} /> : <Portrait model={ANY} branches={LOOKS[icon]} spread={0.82} />}
      </span>
      <div className="blank-text">
        <Heading className="blank-title">{title}</Heading>
        {body && <p className="blank-body">{body}</p>}
        {children}
        {(primary || secondary) && (
          <div className="blank-actions">
            {primary}
            {secondary}
          </div>
        )}
      </div>
    </div>
  );
}
