// Pure helpers for the "Published" markers on the trend chart. The chart's x-axis is by check
// (index), not by time, so an event is placed between the two checks around it, proportionally.
import type { Campaign } from "../../api/types";
import { eventsNewestFirst } from "./campaignModel";

/** One published campaign, as the trend chart draws it. */
export interface PublishMarker {
  at: string;
  headline: string;
  campaignId: string;
}

/** One marker per campaign: its first successful publish. Oldest first. */
export function publishMarkers(campaigns: Campaign[]): PublishMarker[] {
  const out: PublishMarker[] = [];
  for (const c of campaigns) {
    const published = eventsNewestFirst(c.events ?? []).filter((e) => e.outcome === "published");
    const first = published[published.length - 1];
    if (first?.at) out.push({ at: first.at, headline: c.headline || c.action, campaignId: c.campaign_id });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Where an event sits on an index axis of checks completed at `times` (ms, ascending): a fractional
 * index between the checks around it. `after` = later than the newest check (drawn just past it);
 * null = before the first check or an invalid time.
 */
export function markerIndex(times: number[], at: number): { index: number; after: boolean } | null {
  const n = times.length;
  if (!n || !Number.isFinite(at) || at < times[0]) return null;
  if (at >= times[n - 1]) return { index: n - 1, after: at > times[n - 1] };
  for (let i = 0; i < n - 1; i++) {
    const a = times[i];
    const b = times[i + 1];
    if (at >= a && at < b) return { index: i + (b > a ? (at - a) / (b - a) : 0), after: false };
  }
  return null;
}
