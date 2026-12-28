/* oxlint-disable react/only-export-components -- the module list and the two menus made from it */
// The hub and its four modules: words on the wall, and the same five as tabs on a phone.
import { ChartSpline, Store, TreeDeciduous, Users, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLayoutEffect } from "react";
import type { MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useT } from "../i18n";
import type { MessageKey } from "../i18n";
import { scrollBehavior } from "../settings/motion";
import { brandPath, isStudio, moduleOf, pageOf } from "./paths";
import type { BrandPage, ModuleKey } from "./paths";
import { ReadingLine } from "./ReadingLine";

export const MODULES: { key: ModuleKey; to: BrandPage; label: MessageKey; icon: LucideIcon }[] = [
  { key: "hub", to: "", label: "app.nav.hub", icon: TreeDeciduous },
  { key: "details", to: "details", label: "app.nav.details", icon: Store },
  { key: "analysis", to: "analysis", label: "app.nav.analysis", icon: ChartSpline },
  { key: "rivals", to: "rivals", label: "app.nav.rivals", icon: Users },
  { key: "fixes", to: "fixes", label: "app.nav.fixes", icon: Wrench },
];

export function ModuleNav({ brandKey }: { brandKey: string }) {
  const t = useT();
  const { pathname } = useLocation();
  const here = moduleOf(pathname);
  return (
    <nav className="parts" aria-label={t("app.nav.label")}>
      {MODULES.map((m) => (
        <Link key={m.key} to={brandPath(brandKey, m.to)} aria-current={m.key === here ? "page" : undefined}>
          <span>{t(m.label)}</span>
          {m.key === here && <ReadingLine key={pathname} />}
        </Link>
      ))}
    </nav>
  );
}

export function TabBar({ brandKey }: { brandKey: string }) {
  const t = useT();
  const { pathname } = useLocation();
  const here = moduleOf(pathname);
  const shown = !isStudio(pathname);

  // Things pinned to the bottom of the screen leave room for the bar (styles/frame.css).
  useLayoutEffect(() => {
    if (!shown) return;
    document.documentElement.dataset.tabbar = "";
    return () => {
      delete document.documentElement.dataset.tabbar;
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <nav className="tabbar" aria-label={t("app.nav.label")}>
      {MODULES.map(({ key, to, label, icon: Icon }) => {
        const current = key === here;
        // Pressing the tab of the page you're on takes you back to its top, as phones do.
        const atHome = current && pageOf(pathname) === to;
        const toTop = (e: MouseEvent) => {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: scrollBehavior() });
        };
        return (
          <Link key={key} to={brandPath(brandKey, to)} aria-current={current ? "page" : undefined} onClick={atHome ? toTop : undefined}>
            <Icon size={21} aria-hidden="true" />
            <span>{t(label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
