/* oxlint-disable react/only-export-components -- the link and its hooks belong together */
// Page changes animate through React's <ViewTransition> (shell/Frame.tsx), which follows every
// router navigation by itself, so these are plain links. The names stay for the many callers.
import { Link, useNavigate } from "react-router-dom";
import type { LinkProps } from "react-router-dom";

export type NavDirection = "forward" | "back" | "tab";

export function TransitionLink({ to, direction: _direction, ...rest }: LinkProps & { to: string; direction?: NavDirection }) {
  return <Link to={to} {...rest} />;
}

export function useTransitionNavigate(): (to: string) => void {
  return useNavigate();
}

/** RouteFocus waits for a running morph; React schedules its own, so there is nothing to wait for. */
export function viewTransitionFinished(): Promise<void> | null {
  return null;
}
