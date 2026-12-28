import { describe, expect, it } from "vitest";
import type { WebsiteCheckId, WebsiteFinding, WebsiteStatus } from "../../api/types";
import { getT } from "../../i18n";
import { headline, readAddress, seen, sorted, words } from "./websiteModel";

const f = (check: WebsiteCheckId, status: WebsiteStatus, detail: WebsiteFinding["detail"] = {}): WebsiteFinding => ({ check, status, detail });

// Every finding `app.analysis.website.check_site` can produce.
const ALL: WebsiteFinding[] = [
  f("reachable", "ok"),
  f("reachable", "unknown", { reason: "robots" }),
  ...["blocked", "unsupported", "failed"].map((reason) => f("reachable", "problem", { reason })),
  f("https", "ok"),
  f("https", "problem"),
  f("crawlers_search", "problem", { kept_out: ["OAI-SearchBot"] }),
  f("crawlers_user", "warning", { kept_out: ["ChatGPT-User"] }),
  f("crawlers_grounding", "warning", { kept_out: ["Google-Extended"] }),
  f("crawlers_training", "info", { kept_out: ["GPTBot"] }),
  ...(["search", "user", "grounding", "training"] as const).flatMap((p) => [f(`crawlers_${p}`, "ok"), f(`crawlers_${p}`, "unknown", { reason: "robots_unreadable" })]),
  ...(["ok", "problem", "warning"] as const).map((s) => f("indexing", s)),
  ...(["ok", "problem"] as const).flatMap((s) => [f("text", s, { words: 12 }), f("name", s), f("address", s), f("hours", s)]),
  f("address", "unknown", { reason: "not_confirmed" }),
  f("hours", "unknown", { reason: "not_confirmed" }),
  ...(["name", "address", "hours", "markup"] as const).map((c) => f(c, "unknown", { reason: "partly_read" })),
  f("markup", "ok", { types: ["Store"] }),
  f("markup", "warning", { types: ["Store"], broken: 1 }),
  f("markup", "warning", { reason: "not_found", broken: 0 }),
  f("markup", "warning", { reason: "not_found", broken: 1 }),
  f("markup_facts", "ok"),
  f("markup_facts", "problem", { wrong: ["name", "address", "hours"] }),
  f("markup_facts", "unknown", { reason: "no_markup" }),
  f("markup_facts", "unknown", { reason: "nothing_to_compare" }),
  f("faq", "ok"),
  f("faq", "info"),
  f("faq", "unknown", { reason: "not_read" }),
];

describe("websiteModel", () => {
  it("has words for every finding in every language", () => {
    for (const lang of ["en", "hi", "mr"] as const) {
      for (const finding of ALL) {
        const w = words(finding, getT(lang));
        for (const text of [w.title, w.means, w.fix]) if (text !== null) expect(text, `${lang} ${JSON.stringify(finding)}`).not.toMatch(/^website\.|[{}]/);
        if (finding.status === "problem" || finding.status === "warning") expect([w.means, w.fix], JSON.stringify(finding)).not.toContain(null);
      }
    }
  });

  it("names the crawlers and the wrong details", () => {
    const t = getT("en");
    expect(words(f("crawlers_search", "problem", { kept_out: ["A", "B"] }), t).fix).toContain("A, B");
    expect(words(f("markup_facts", "problem", { wrong: ["hours"] }), t).means).toContain("opening hours");
    expect(words(f("hours", "unknown", { reason: "not_confirmed" }), t).title).toContain("opening hours");
  });

  it("sorts, heads and sums up the findings", () => {
    const findings = [f("reachable", "ok"), f("https", "warning"), f("name", "problem"), f("address", "unknown"), f("markup", "warning", { types: ["Store"], broken: 1 })];
    const { toFix, passed, other } = sorted(findings);
    expect([toFix.map((x) => x.check), passed.length, other.length]).toEqual([["name", "https", "markup"], 1, 1]);
    expect(headline({ findings })).toBe("fix");
    expect(headline({ findings: [f("reachable", "ok")] })).toBe("clear");
    expect(headline({ findings: [f("reachable", "ok"), f("crawlers_search", "problem")] })).toBe("shut");
    expect(headline({ findings: [f("reachable", "unknown", { reason: "robots" })] })).toBe("unread");
    expect(seen(findings).map((s) => s.state)).toEqual(["yes", "no", "unknown", "unknown", "yes"]);
  });

  it("reads an address however it is typed, and says what is wrong with one that isn't a website", () => {
    expect(readAddress("  YourShop.in ")).toEqual({ url: "https://yourshop.in/", host: "yourshop.in" });
    expect(readAddress("http://www.shop.co.in/about")).toEqual({ url: "http://www.shop.co.in/about", host: "shop.co.in" });
    const problem = (s: string) => (readAddress(s) as { problem?: string }).problem;
    expect(["", "me@shop.in", "instagram.com/shop", "https://maps.app.goo.gl/x", "my shop", "shop", "192.168.0.1"].map(problem)).toEqual(["empty", "email", "social", "listing", "invalid", "invalid", "invalid"]);
  });
});
