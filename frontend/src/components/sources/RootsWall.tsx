// Under the tree: the pages AI reads most, each at the end of a root. Pick one and its root fills with sap, and the branches
// it feeds stand up.
import { useLayoutEffect, useMemo, useRef } from "react";
import type { SourcePage } from "../../api/types";
import { treeLabel } from "../../brand/describe";
import { useLatestView } from "../../brand/useView";
import { footOf, Tree } from "../../tree/Tree";
import { blankTree } from "../../tree/model";
import { stage } from "../../tree/stage";
import { useT } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { hostOf } from "./sourceModel";

const SHOWN = 4;

const topOf = (el: Element | undefined) => {
  const b = el?.getBoundingClientRect();
  return b?.width ? { x: b.left + b.width / 2, y: b.top + 6 } : null;
};

export const whose = (page: Pick<SourcePage, "status">) => (page.status === "names_you" ? "you" : page.status === "gap" || page.status === "rival_page" ? "rival" : "nobody");

export function RootsWall({ pages, open, feeds, onOpen }: { pages: SourcePage[]; open: string | null; /** The questions the open page is behind. */ feeds: ReadonlySet<string>; onOpen: (id: string | null) => void }) {
  const t = useT();
  const { questions } = useBrandData();
  const { view } = useLatestView();
  const blank = useMemo(() => blankTree(questions?.scored_count || 17), [questions?.scored_count]);
  const model = view?.model ?? blank;
  const shown = useMemo(() => pages.slice(0, SHOWN), [pages]);
  const fed = useMemo(() => new Set(model.branches.flatMap((p, i) => (feeds.has(p.id) ? [i] : []))), [model, feeds]);
  const soil = useRef<HTMLDivElement>(null);
  const wall = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    stage.soil(() => {
      const b = soil.current?.getBoundingClientRect();
      return b && b.bottom > -40 ? { top: b.top, bottom: b.bottom + 60 } : null;
    });
    return () => stage.soil(null);
  }, []);

  useLayoutEffect(() => {
    shown.forEach((p, i) => stage.root(`root-${i}`, { from: () => footOf(wall.current?.querySelector(".tree-box"), i % 2 ? 0.02 : -0.02), to: () => topOf(list.current?.children[i]), hold: 34, grown: 1, lit: p.page_id === open, side: "top" }));
    return () => shown.forEach((_, i) => stage.root(`root-${i}`, null));
  }, [shown, open]);

  return (
    <div ref={wall} className="roots">
      <Tree model={model} label={treeLabel(model, t)} highlight={fed.size ? fed : null} open />
      <div ref={soil} className="roots-soil">
        <ul ref={list}>
          {shown.map((p) => (
            <li key={p.page_id}>
              <button type="button" aria-pressed={p.page_id === open} aria-label={p.title || hostOf(p.url)} onClick={() => onOpen(p.page_id === open ? null : p.page_id)}>
                <span className={`key key-${whose(p)}`} aria-hidden="true" />
                {hostOf(p.url)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
