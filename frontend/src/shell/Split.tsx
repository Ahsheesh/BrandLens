// A page in two halves: the wall, where the tree stands, and a white sheet with the words on it. On a phone the sheet
// slides up over the wall.
import type { ReactNode } from "react";

export function Split({ wall, children, className = "" }: { wall: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`split ${className}`}>
      <div className="stage">{wall}</div>
      <div className="sheet-paper" data-covers="">
        {children}
      </div>
    </div>
  );
}

/** A plant label stuck in by the stem: the tree's own words, or those of the branch you point at. */
export function PlantLabel({ children, className = "", live = false }: { children: ReactNode; className?: string; live?: boolean }) {
  return (
    <div className={`label ${className}`} aria-live={live ? "polite" : undefined}>
      {children}
    </div>
  );
}
