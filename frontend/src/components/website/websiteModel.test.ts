import { describe, expect, it } from "vitest";
import type { WebsiteCheckId, WebsiteFinding, WebsiteStatus } from "../../api/types";
import { getT } from "../../i18n";
import { grouped, sentence } from "./websiteModel";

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
  it("has a sentence for every finding in every language", () => {
    for (const lang of ["en", "hi", "mr"] as const) {
      for (const finding of ALL) {
        const text = sentence(finding, getT(lang));
        expect(text, `${lang} ${JSON.stringify(finding)}`).not.toMatch(/^website\.|[{}]/);
      }
    }
  });

  it("names the crawlers and the wrong details", () => {
    const t = getT("en");
    expect(sentence(f("crawlers_search", "problem", { kept_out: ["A", "B"] }), t)).toContain("keeps out A, B.");
    expect(sentence(f("markup_facts", "problem", { wrong: ["hours"] }), t)).toContain("opening hours");
    expect(sentence(f("hours", "unknown", { reason: "not_confirmed" }), t)).toContain("opening hours");
  });

  it("puts what needs work first and keeps the order otherwise", () => {
    const { access, details } = grouped([f("reachable", "ok"), f("https", "problem"), f("indexing", "ok"), f("text", "ok"), f("name", "unknown"), f("markup", "problem")]);
    expect(access.map((x) => x.check)).toEqual(["https", "reachable", "indexing"]);
    expect(details.map((x) => x.check)).toEqual(["markup", "name", "text"]);
  });
});
