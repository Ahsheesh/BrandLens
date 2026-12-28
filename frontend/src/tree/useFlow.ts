import { useLayoutEffect } from "react";
import type { RefObject } from "react";

/** The wall scrolls away with this page, so the tree and its roots stay glued to the cards. On a page longer than the
 * wall the picture fades out at its foot instead of being cut. `shown` changes once the page's element is there. */
export function useFlow(page: RefObject<HTMLElement | null>, shown: unknown) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      root.dataset.flow = page.current && page.current.offsetHeight > window.innerHeight + 8 ? "long" : "";
    };
    measure();
    const sizes = new ResizeObserver(measure);
    if (page.current) sizes.observe(page.current);
    return () => {
      sizes.disconnect();
      delete root.dataset.flow;
    };
  }, [page, shown]);
}
