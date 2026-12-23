import type { WebsiteCheckId, WebsiteFinding } from "../../api/types";
import type { MessageKey, TFunction, Vars } from "../../i18n";

const ACCESS: readonly WebsiteCheckId[] = ["reachable", "https", "crawlers_search", "crawlers_user", "crawlers_grounding", "crawlers_training", "indexing"];
const URGENCY: Record<WebsiteFinding["status"], number> = { problem: 0, warning: 1, unknown: 2, info: 3, ok: 4 };

/** Findings in the two groups the page shows, the ones that need work first. */
export function grouped(findings: WebsiteFinding[]): { access: WebsiteFinding[]; details: WebsiteFinding[] } {
  const sorted = findings
    .map((f, i) => ({ f, i }))
    .sort((a, b) => URGENCY[a.f.status] - URGENCY[b.f.status] || a.i - b.i)
    .map(({ f }) => f);
  return { access: sorted.filter((f) => ACCESS.includes(f.check)), details: sorted.filter((f) => !ACCESS.includes(f.check)) };
}

const UNKNOWN: Record<string, MessageKey> = {
  not_read: "website.unknown.not_read",
  robots_unreadable: "website.unknown.robots_unreadable",
  partly_read: "website.unknown.partly_read",
  nothing_to_compare: "website.unknown.nothing_to_compare",
  no_markup: "website.unknown.no_markup",
  robots: "website.reachable.robots",
};
const REACHABLE: Record<string, MessageKey> = {
  blocked: "website.reachable.blocked",
  unsupported: "website.reachable.unsupported",
};

/** The sentence for one finding. */
export function sentence(f: WebsiteFinding, t: TFunction): string {
  const { reason, kept_out, words, types, broken, wrong } = f.detail;
  if (f.status === "unknown") {
    if (reason === "not_confirmed") return t(f.check === "hours" ? "website.unknown.hours" : "website.unknown.address");
    return t(UNKNOWN[reason ?? ""] ?? "website.unknown.not_read");
  }
  if (f.check === "reachable" && f.status === "problem") return t(REACHABLE[reason ?? ""] ?? "website.reachable.failed");
  if (f.check === "markup" && reason === "not_found") return t(broken ? "website.markup.broken" : "website.markup.missing");
  const vars: Vars = {
    names: kept_out?.join(", ") ?? "",
    n: words ?? 0,
    types: types?.join(", ") ?? "",
    what: wrong?.map((w) => t(`website.what.${w}` as MessageKey)).join(", ") ?? "",
  };
  return t(`website.${f.check}.${f.status}` as MessageKey, vars);
}
