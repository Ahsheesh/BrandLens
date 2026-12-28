import type { Paper } from "../tree/stage";

// Every address inside a business, and which of the four modules it belongs to.
export type BrandPage = "" | "details" | "analysis" | "answers" | "languages" | "rivals" | "sources" | "fixes" | "website" | "experiments" | "check" | "story";
export type ModuleKey = "hub" | "details" | "analysis" | "rivals" | "fixes";

export function brandPath(brandKey: string, page: BrandPage = "", sub?: string): string {
  const base = `/brands/${encodeURIComponent(brandKey)}`;
  const withPage = page ? `${base}/${page}` : base;
  return sub ? `${withPage}/${encodeURIComponent(sub)}` : withPage;
}

const HOME: Record<string, ModuleKey> = {
  "": "hub",
  details: "details",
  analysis: "analysis",
  answers: "analysis",
  languages: "analysis",
  rivals: "rivals",
  sources: "rivals",
  fixes: "fixes",
  website: "fixes",
  experiments: "fixes",
};

/** The page inside a business ("" is the hub), or null outside one. */
export function pageOf(pathname: string): string | null {
  const m = /^\/brands\/[^/]+(?:\/([^/]*))?/.exec(pathname);
  return m ? (m[1] ?? "") : null;
}

/** The module a page belongs to; a check and the story belong to none. */
export function moduleOf(pathname: string): ModuleKey | null {
  const page = pageOf(pathname);
  return page === null ? null : (HOME[page] ?? null);
}

/** Each part of the app hangs its own paper on the wall. */
const PAPER: Record<ModuleKey, Paper> = { hub: "forest", details: "umber", analysis: "slate", rivals: "coal", fixes: "moss" };

export function paperOf(pathname: string): Paper {
  if (pageOf(pathname) === "check") return "night";
  return PAPER[moduleOf(pathname) ?? "hub"];
}

/** Pages that use the whole wall. The others put a white sheet of words beside the tree. */
export function isWide(pathname: string): boolean {
  const page = pageOf(pathname);
  return pathname === "/app" || page === "" || page === "check";
}

/** Campaign Studio has its own bar at the bottom of a phone, so the tabs step aside. */
export function isStudio(pathname: string): boolean {
  return /^\/brands\/[^/]+\/(fixes|recommendations)\/[^/]+/.test(pathname);
}
