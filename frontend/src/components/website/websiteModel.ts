import type { WebsiteCheck, WebsiteFinding, WebsiteStatus } from "../../api/types";
import type { MessageKey, TFunction, Vars } from "../../i18n";

const URGENCY: Record<WebsiteStatus, number> = { problem: 0, warning: 1, unknown: 2, info: 3, ok: 4 };

/** The findings that ask for work (worst first), those that passed, and the rest. */
export function sorted(findings: WebsiteFinding[]): { toFix: WebsiteFinding[]; passed: WebsiteFinding[]; other: WebsiteFinding[] } {
  return {
    toFix: findings.filter((f) => f.status === "problem" || f.status === "warning").sort((a, b) => URGENCY[a.status] - URGENCY[b.status]),
    passed: findings.filter((f) => f.status === "ok"),
    other: findings.filter((f) => f.status === "unknown" || f.status === "info"),
  };
}

export type Headline = "shut" | "fix" | "clear" | "unread";

/** Which sentence heads the result. "shut": the page, or the crawlers behind AI answers, are kept out. */
export function headline(check: Pick<WebsiteCheck, "findings">): Headline {
  const is = (id: WebsiteFinding["check"], status: WebsiteStatus) => check.findings.some((f) => f.check === id && f.status === status);
  if (is("reachable", "problem") || is("crawlers_search", "problem")) return "shut";
  if (check.findings.some((f) => f.status === "problem" || f.status === "warning")) return "fix";
  return is("reachable", "ok") ? "clear" : "unread";
}

const SEEN = ["reachable", "name", "address", "hours", "markup"] as const;
export type Seen = (typeof SEEN)[number];

/** The few things an AI would take from the page, each found, missing or not checked. */
export function seen(findings: WebsiteFinding[]): { check: Seen; state: "yes" | "no" | "unknown" }[] {
  return SEEN.map((check) => {
    const f = findings.find((x) => x.check === check);
    // A broken second block does not take away details that were found.
    const found = f?.status === "ok" || (check === "markup" && f?.status === "warning" && f.detail.reason !== "not_found");
    return { check, state: found ? "yes" : !f || f.status === "unknown" ? "unknown" : "no" };
  });
}

export interface Words {
  title: string;
  /** What it means for the shop. */
  means: string | null;
  /** What to change, said so it can be sent to whoever looks after the site. */
  fix: string | null;
}

/** Which set of words one finding gets. */
function stem(f: WebsiteFinding): string {
  const { reason, broken } = f.detail;
  if (f.status === "unknown") {
    if (reason === "not_confirmed") return f.check === "hours" ? "unknown.hours" : "unknown.address";
    return `unknown.${reason ?? "not_read"}`;
  }
  if (f.check === "reachable" && f.status === "problem") return `reachable.${reason === "blocked" || reason === "unsupported" ? reason : "failed"}`;
  if (f.check === "markup" && reason === "not_found") return broken ? "markup.broken" : "markup.missing";
  return `${f.check}.${f.status}`;
}

export function words(f: WebsiteFinding, t: TFunction): Words {
  const { kept_out, words: count, types, wrong } = f.detail;
  const vars: Vars = {
    names: kept_out?.join(", ") ?? "",
    n: count ?? 0,
    types: types?.join(", ") ?? "",
    what: wrong?.map((w) => t(`website.what.${w}` as MessageKey)).join(", ") ?? "",
  };
  const base = `website.finding.${stem(f)}`;
  const part = (name: string) => t(`${base}.${name}` as MessageKey, vars);
  // What passed, or couldn't be checked, is one sentence; a note has no fix.
  const asks = f.status === "problem" || f.status === "warning";
  return { title: part("title"), means: asks || f.status === "info" ? part("means") : null, fix: asks ? part("fix") : null };
}

export type Address = { url: string; host: string } | { problem: "empty" | "email" | "social" | "listing" | "invalid" };

const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.com|wa\.me|whatsapp\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|linktr\.ee)$/;
const LISTING = /(^|\.)(zomato\.com|swiggy\.com|justdial\.com|g\.page|goo\.gl|g\.co)$|^(www\.)?google\.[a-z.]+$|^maps\.google\./;

/** What the owner typed, as a web address to read, or why it isn't one. */
export function readAddress(typed: string): Address {
  const text = typed.trim();
  if (!text) return { problem: "empty" };
  if (/^[^/\s]+@[^/\s]+$/.test(text)) return { problem: "email" };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { problem: "invalid" };
  }
  const host = url.hostname;
  if (/\s/.test(text) || url.username || !/^[^.]+(\.[^.]+)*\.([a-z]{2,}|xn--[a-z0-9-]+)$/.test(host)) return { problem: "invalid" };
  if (SOCIAL.test(host)) return { problem: "social" };
  if (LISTING.test(host)) return { problem: "listing" };
  return { url: url.href, host: host.replace(/^www\./, "") };
}
