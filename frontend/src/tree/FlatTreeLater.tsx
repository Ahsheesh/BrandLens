// The flat tree, fetched apart from the page: it stands in until the 3D tree is there, or for good without 3D.
import { lazy, Suspense } from "react";
import type { ComponentProps } from "react";
import type { FlatTree as Flat } from "./FlatTree";

let shape: typeof import("./shape") | null = null;

const load = async () => {
  const [drawing, itsShape] = await Promise.all([import("./FlatTree"), import("./shape")]);
  shape = itsShape;
  return { default: drawing.FlatTree };
};

// It is only a picture, and error pages show it too: if it can't be fetched, the page goes on without it.
const Drawn = lazy(() => load().catch(() => ({ default: (() => null) as unknown as typeof Flat })));

export const FlatTree = (props: ComponentProps<typeof Flat>) => (
  <Suspense fallback={null}>
    <Drawn {...props} />
  </Suspense>
);

/** `branchAt` of shape.ts: nothing is near until the drawing is there. */
export const flatBranchAt = (x: number, y: number, n: number): number | null => shape?.branchAt(x, y, n) ?? null;
