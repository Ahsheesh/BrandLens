// A page of one of the four modules: the tree on the wall, and on the sheet the tabs to the module's other pages, a
// title, one line on what it answers, and the page itself.
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { BrandStage } from "../../brand/BrandStage";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { PageError, PageLoading } from "../../pages/PageState";
import { brandPath, pageOf } from "../../shell/paths";
import type { BrandPage, ModuleKey } from "../../shell/paths";
import { Split } from "../../shell/Split";

export type Section = Exclude<ModuleKey, "hub">;

const TABS: Partial<Record<Section, { path: BrandPage; label: MessageKey }[]>> = {
  analysis: [
    { path: "analysis", label: "app.tabs.analysis" },
    { path: "answers", label: "app.tabs.answers" },
    { path: "languages", label: "app.tabs.languages" },
  ],
  rivals: [
    { path: "rivals", label: "app.tabs.rivals" },
    { path: "sources", label: "app.tabs.sources" },
  ],
  fixes: [
    { path: "fixes", label: "app.tabs.fixes" },
    { path: "website", label: "app.tabs.website" },
    { path: "experiments", label: "app.tabs.experiments" },
  ],
};

export interface Tab {
  to: string;
  label: string;
  current: boolean;
}

function useTabs(section: Section): Tab[] {
  const t = useT();
  const { brandKey } = useBrandData();
  const here = pageOf(useLocation().pathname);
  return (TABS[section] ?? []).map((tab) => ({ to: brandPath(brandKey, tab.path), label: t(tab.label), current: tab.path === here }));
}

export function ModuleShell({
  section,
  title,
  blurb,
  actions,
  wall,
  tabs,
  className = "",
  children,
}: {
  section: Section;
  title: ReactNode;
  blurb?: ReactNode;
  actions?: ReactNode;
  /** What stands on the wall; the latest check's tree when left out. */
  wall?: ReactNode;
  /** Instead of the pages of this module: parts of this one page. */
  tabs?: Tab[];
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  const { status, error, reload } = useBrandData();
  const pages = useTabs(section);
  const shown = tabs ?? pages;
  return (
    <Split wall={wall ?? <BrandStage />} className={className}>
      <div className="module" data-module={section} key={section + className}>
        {shown.length > 0 && (
          <nav className="pick page-tabs" aria-label={t(`app.nav.${section}`)}>
            {shown.map((tab) => (
              <Link key={tab.to} to={tab.to} aria-current={tab.current ? "page" : undefined}>
                {tab.label}
              </Link>
            ))}
          </nav>
        )}
        <header className="page-top">
          <div className="page-titles">
            <h1>{title}</h1>
            {blurb && <p className="page-blurb">{blurb}</p>}
          </div>
          {actions && <div className="page-actions">{actions}</div>}
        </header>
        {status === "error" && <PageError detail={error} onRetry={reload} />}
        {status === "loading" && <PageLoading />}
        {status === "ready" && children}
      </div>
    </Split>
  );
}
