import { describe, expect, it } from "vitest";
import type { Campaign, Variant } from "../../api/types";
import type { BoardCard, BoardColumnView } from "../../components/board/boardModel";
import { draftTabs, moveQueue, stageOf, whatsappLink, wordsOf } from "./move";

const campaign = (over: Partial<Campaign>): Campaign => ({
  campaign_id: "c1",
  brand_key: "b",
  recommendation_id: "r",
  gap_id: "g",
  action: "faq_page",
  suggestion_key: "faq_page|",
  status: "ready",
  created_at: "",
  updated_at: "",
  headline: "",
  variants: [],
  assets: [],
  deliverables: [],
  events: [],
  drafted_by: "template",
  approved_at: null,
  job_id: null,
  ...over,
});

const card = (key: string, column: BoardCard["column"], withSuggestion = true): BoardCard =>
  ({ key, column, suggestion: withSuggestion ? ({ key } as BoardCard["suggestion"]) : null, action: key, competitorId: null, competitor: null, updatedAt: null });

const columns: BoardColumnView[] = [
  { id: "suggested", cards: [card("s1", "suggested"), card("s2", "suggested")] },
  { id: "saved", cards: [card("v1", "saved")] },
  { id: "in_progress", cards: [card("hand", "in_progress"), card("drafted", "in_progress"), card("gone", "in_progress", false)] },
  { id: "done", cards: [card("d1", "done")] },
  { id: "rejected", cards: [card("x1", "rejected")] },
];

const variant = (channel: Variant["channel"], over: Partial<Variant> = {}): Variant => ({
  channel,
  text: `text for ${channel}`,
  hashtags: [],
  link: null,
  asset_id: null,
  alt_text: null,
  enabled: true,
  approved_hash: null,
  issues: [],
  ...over,
});

describe("stageOf", () => {
  it("follows a campaign from nothing to sent", () => {
    expect(stageOf(null)).toBe("none");
    expect(stageOf(campaign({ status: "generating" }))).toBe("drafting");
    expect(stageOf(campaign({ status: "failed" }))).toBe("failed");
    expect(stageOf(campaign({ status: "ready" }))).toBe("review");
    expect(stageOf(campaign({ status: "approved", approved_at: "2026-10-11T00:00:00Z" }))).toBe("approved");
    expect(stageOf(campaign({ status: "partially_published" }))).toBe("sent");
  });
});

describe("moveQueue", () => {
  const find = (c: BoardCard) => (c.key === "drafted" ? campaign({ status: "ready" }) : null);

  it("finishes what was started, then goes by priority, then saved, then by hand", () => {
    expect(moveQueue(columns, find).map((c) => c.key)).toEqual(["drafted", "s1", "s2", "v1", "hand"]);
  });

  it("puts skipped fixes last without losing them", () => {
    expect(moveQueue(columns, find, new Set(["drafted", "s1"])).map((c) => c.key)).toEqual(["s2", "v1", "hand", "drafted", "s1"]);
  });
});

describe("draftTabs", () => {
  const variants = [variant("sandbox"), variant("x"), variant("instagram"), variant("linkedin", { enabled: false }), variant("export")];

  it("shows the posts in a fixed order, without the practice channel, the pack or switched-off ones", () => {
    expect(draftTabs(campaign({ variants })).map((t) => t.id)).toEqual(["instagram", "x"]);
  });

  it("puts a message to send first and other written text last", () => {
    const tabs = draftTabs(
      campaign({
        variants,
        deliverables: [
          { kind: "faq", title: "Questions", body: "Q and A", extra: {} },
          { kind: "review_request", title: "Ask for a review", body: "Would you review us?", extra: {} },
        ],
      }),
    );
    expect(tabs.map((t) => t.id)).toEqual(["m1", "instagram", "x", "m0"]);
    expect(wordsOf(tabs[0])).toBe("Would you review us?");
  });

  it("copies an email with its subject and a post with its hashtags", () => {
    const [mail] = draftTabs(campaign({ deliverables: [{ kind: "outreach_email", title: "Add us", body: "Hello", extra: {} }] }));
    expect(wordsOf(mail)).toBe("Add us\n\nHello");
    const [post] = draftTabs(campaign({ variants: [variant("instagram", { hashtags: ["vadapav"] })] }));
    expect(wordsOf(post)).toContain("#vadapav");
  });

  it("takes the markdown marks out and doesn't repeat an email's subject", () => {
    const body = "# Outreach email\n\n**Subject:** Add us\n\nHello";
    const [mail] = draftTabs(campaign({ deliverables: [{ kind: "outreach_email", title: "Add us", body, extra: {} }] }));
    expect(wordsOf(mail)).toBe("Subject: Add us\n\nHello");
  });

  it("builds a WhatsApp link that carries the words safely", () => {
    expect(whatsappLink("a & b?")).toBe("https://wa.me/?text=a%20%26%20b%3F");
  });
});
