// What autopilot offers next, and what there is to show for it. Pure: the page does the calls.
import type { Campaign, ChannelId, Deliverable, DeliverableKind, Variant } from "../../api/types";
import type { BoardCard, BoardColumnView } from "../../components/board/boardModel";
import { indexCampaigns } from "../../components/campaign/CampaignIndex";
import { composePost, isApproved } from "../../components/campaign/campaignModel";
import { branchesFor } from "../../tree/model";
import type { TreeModel } from "../../tree/model";

export type Stage = "none" | "drafting" | "failed" | "review" | "approved" | "sent";

export function stageOf(c: Pick<Campaign, "status" | "approved_at"> | null | undefined): Stage {
  if (!c) return "none";
  if (c.status === "generating") return "drafting";
  if (c.status === "failed") return "failed";
  if (c.status === "published" || c.status === "partially_published") return "sent";
  return isApproved(c) ? "approved" : "review";
}

/** Finds what has been written for a fix. */
export function campaignFinder(campaigns: Campaign[]): (card: BoardCard) => Campaign | null {
  const byKey = indexCampaigns(campaigns);
  return (card) => byKey.get(card.key) ?? (card.suggestion ? byKey.get(card.suggestion.lead.recommendation_id) : undefined) ?? null;
}

/**
 * Open fixes in the order autopilot offers them: one already being written first (finish what you
 * started), then by priority, then the ones saved for later, then ones the owner is doing by hand.
 * Skipped ones go to the end, so that "skip" never loses anything.
 */
export function moveQueue(
  columns: BoardColumnView[],
  campaignFor: (card: BoardCard) => Campaign | null | undefined,
  skipped: ReadonlySet<string> = new Set(),
): BoardCard[] {
  const column = (id: BoardColumnView["id"]) => (columns.find((c) => c.id === id)?.cards ?? []).filter((c) => c.suggestion);
  const doing = column("in_progress");
  const started = doing.filter((c) => {
    const stage = stageOf(campaignFor(c));
    return stage !== "none" && stage !== "sent";
  });
  const byHand = doing.filter((c) => !started.includes(c));
  const all = [...started, ...column("suggested"), ...column("saved"), ...byHand];
  return [...all.filter((c) => !skipped.has(c.key)), ...all.filter((c) => skipped.has(c.key))];
}

/** The branches a fix is about that still have room to grow; null when that is nearly all of them. */
export function branchesToWin(model: TreeModel, evidence: string[]): Set<number> | null {
  const open = new Set([...branchesFor(model, evidence)].filter((i) => model.branches[i].named < model.branches[i].total));
  return open.size && open.size < model.branches.length * 0.9 ? open : null;
}

export type DraftTab =
  | { id: string; kind: "message"; deliverable: Deliverable }
  | { id: ChannelId; kind: "post"; variant: Variant };

/** Apps in the order shown. The practice channel and the download pack aren't places to read a post. */
const APPS: ChannelId[] = ["instagram", "facebook_page", "whatsapp", "google_business", "x", "linkedin"];
/** Written things the owner sends to someone, which matter more than the posts. */
const MESSAGES: DeliverableKind[] = ["review_request", "listing", "outreach_email", "community_answer"];

export function draftTabs(c: Pick<Campaign, "variants" | "deliverables">): DraftTab[] {
  const posts: DraftTab[] = APPS.flatMap((id) => {
    const variant = c.variants.find((v) => v.channel === id && v.enabled);
    return variant ? [{ id, kind: "post" as const, variant }] : [];
  });
  const messages: DraftTab[] = c.deliverables.map((deliverable, i) => ({ id: `m${i}`, kind: "message" as const, deliverable }));
  const first = messages.filter((m) => m.kind === "message" && MESSAGES.includes(m.deliverable.kind));
  return [...first, ...posts, ...messages.filter((m) => !first.includes(m))];
}

/** Written text without its markdown marks: the first heading, `#`, `**` and `__`. */
export function plain(body: string): string {
  return body
    .replace(/^\s*#{1,6} .*\n+/, "")
    .replace(/^#{1,6} +/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .trim();
}

/** Exactly what "Copy" puts on the clipboard, and what the card shows for a message. */
export function wordsOf(tab: DraftTab): string {
  if (tab.kind === "post") return composePost(tab.variant);
  const { kind, title, body } = tab.deliverable;
  const words = plain(body);
  return kind === "outreach_email" && title && !/^Subject:/m.test(words) ? `${title}\n\n${words}` : words;
}

export function whatsappLink(words: string): string {
  return `https://wa.me/?text=${encodeURIComponent(words)}`;
}
