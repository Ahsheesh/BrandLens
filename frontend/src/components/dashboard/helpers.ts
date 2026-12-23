// Small, pure helpers shared by the dashboard components (agent D).
import { factName } from "../truth/factsModel";
import { useCallback, useMemo } from "react";
import type { Gap, MentionSummary, ProviderInfo, Recommendation } from "../../api/types";
import { useLang, useT } from "../../i18n";
import type { Formatter, Lang, MessageKey, TFunction, Vars } from "../../i18n";
import { oneIn, wholeRank } from "../ui/plain";

const LOCALES: Record<Lang, string> = { en: "en-IN", hi: "hi-IN", mr: "mr-IN" };

/** Composite score (0–100 points, as the backend sends it) -> whole points, clamped; missing -> 0. */
export function toScore(points: number | null | undefined): number {
  if (points === null || points === undefined || Number.isNaN(points)) return 0;
  return Math.round(Math.max(0, Math.min(100, points)));
}

/** Effort level for the three-step meter: 1 -> 1 (low), 2–4 -> 2 (medium), 5+ -> 3 (high). */
export function effortLevel(effort: number | undefined): 1 | 2 | 3 {
  if (effort !== undefined && effort >= 5) return 3;
  if (effort !== undefined && effort >= 2) return 2;
  return 1;
}

/** Effort word: 1 -> low, 3 -> medium, 5+ -> high. */
export function effortKey(effort: number | undefined): MessageKey {
  if (effort !== undefined && effort >= 5) return "dashboard.next.effort.big";
  if (effort !== undefined && effort >= 2) return "dashboard.next.effort.some";
  return "dashboard.next.effort.quick";
}

/** Joins names the way the current language does ("A, B and C" / "A, B और C"). */
export function useListFormat(): (items: string[]) => string {
  const { lang } = useLang();
  return useMemo(() => {
    let lf: Intl.ListFormat | null = null;
    try {
      lf = new Intl.ListFormat(LOCALES[lang], { style: "long", type: "conjunction" });
    } catch {
      lf = null;
    }
    return (items: string[]) => (lf ? lf.format(items) : items.join(", "));
  }, [lang]);
}

/** "25 Sept" in the current language (Western digits). */
export function useShortDate(): (iso: string) => string {
  const { lang } = useLang();
  return useMemo(() => {
    const dtf = new Intl.DateTimeFormat(`${LOCALES[lang]}-u-nu-latn`, { day: "numeric", month: "short" });
    return (iso: string) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? "" : dtf.format(d);
    };
  }, [lang]);
}

/** "6:20 pm" in the current language (Western digits); used when checks share one day. */
export function useShortTime(): (iso: string) => string {
  const { lang } = useLang();
  return useMemo(() => {
    const dtf = new Intl.DateTimeFormat(`${LOCALES[lang]}-u-nu-latn`, { hour: "numeric", minute: "2-digit" });
    return (iso: string) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? "" : dtf.format(d);
    };
  }, [lang]);
}

/** Provider id -> display label ("gemini" -> "Google Gemini"); falls back to the id. */
// AI product names stay as-is; the two offline sources get translated plain names.
export function useProviderLabel(providers: ProviderInfo[] | null | undefined): (id: string) => string {
  const t = useT();
  return useCallback(
    (id: string) => {
      if (id === "synthetic") return t("dashboard.origin.synthetic");
      if (id === "replay") return t("dashboard.origin.replay");
      return providers?.find((p) => p.provider_id === id)?.label || id;
    },
    [providers, t],
  );
}

export function sortByPriority(recs: Recommendation[]): Recommendation[] {
  return [...recs].sort(
    (a, b) =>
      (b.priority ?? 0) - (a.priority ?? 0) ||
      (b.delta_composite ?? 0) - (a.delta_composite ?? 0) ||
      a.recommendation_id.localeCompare(b.recommendation_id),
  );
}

/** One thing to do: recommendations sharing an action (and competitor) grouped under one card. */
export interface Suggestion {
  /** `action|competitor_id` (competitor empty when none) — stable across runs, unlike recommendation IDs. */
  key: string;
  /** Highest-priority recommendation in the group; drives title, effort and points. */
  lead: Recommendation;
  gaps: Gap[];
  refs: string[];
}

const competitorOf = (gap: Gap | undefined): string =>
  typeof gap?.detail?.competitor_id === "string" ? gap.detail.competitor_id : "";

/** The stable group key for a recommendation: `action|competitor_id`. */
export function suggestionKey(rec: Recommendation, gap: Gap | undefined): string {
  return `${rec.action}|${competitorOf(gap)}`;
}

/** Splits a group key back into its action and competitor id (null when the group has none). */
export function parseSuggestionKey(key: string): { action: string; competitorId: string | null } {
  const i = key.indexOf("|");
  if (i < 0) return { action: key, competitorId: null };
  return { action: key.slice(0, i), competitorId: key.slice(i + 1) || null };
}

// The backend can suggest the same action for two gaps (e.g. "get listed" for two AIs).
// A brand owner should see one card per thing to do, with every reason under "Why?".
/** Groups recommendations by `action|competitor_id`, highest priority first (sortByPriority). */
export function groupSuggestions(recs: Recommendation[], gapById: Map<string, Gap>): Suggestion[] {
  const out: Suggestion[] = [];
  const byKey = new Map<string, Suggestion>();
  for (const rec of sortByPriority(recs)) {
    const gap = gapById.get(rec.gap_id);
    const key = suggestionKey(rec, gap);
    const existing = byKey.get(key);
    if (existing) {
      if (gap && !existing.gaps.includes(gap)) existing.gaps.push(gap);
      for (const r of rec.evidence_refs ?? []) if (!existing.refs.includes(r)) existing.refs.push(r);
      continue;
    }
    const s: Suggestion = { key, lead: rec, gaps: gap ? [gap] : [], refs: [...(rec.evidence_refs ?? [])] };
    byKey.set(key, s);
    out.push(s);
  }
  return out;
}

export function humanizeId(value: string | null | undefined): string {
  if (!value) return "";
  const words = value.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function num(detail: Record<string, unknown>, key: string): number | undefined {
  const v = detail[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

const INTENT_EXAMPLE: Record<string, MessageKey> = {
  category_discovery: "dashboard.intent.category_discovery",
  problem_first: "dashboard.intent.problem_first",
  alternative_seeking: "dashboard.intent.alternative_seeking",
  attribute_constrained: "dashboard.intent.attribute_constrained",
  local_contextual: "dashboard.intent.local_contextual",
  recommendation_seeking: "dashboard.intent.recommendation_seeking",
};

type Msg = { key: MessageKey; vars?: Vars };

/** "about 1 in 10 of its answers" / "about half…" / "most…": a share (0–1) in words, never a percentage. */
function freq(share: number | undefined, t: TFunction): string {
  const x = share ?? 0;
  const n = oneIn(x);
  if (n !== null) return t("dashboard.why.share.oneIn", { n });
  return t(x >= 0.75 ? "dashboard.why.share.most" : "dashboard.why.share.half");
}

/**
 * The plain "why" sentence for a gap, built from its structured detail (the same facts
 * as engine.py `_finding`), so it can be translated. Pass the result to <T k vars />.
 * Shares come out as "about 1 in 10" and ranks as whole places; the exact numbers stay in the
 * Analytical view (`gapNumberPairs`). `_fmt` is kept so existing callers needn't change.
 */
export function gapFinding(
  gap: Gap,
  t: TFunction,
  _fmt: Formatter,
  entities: Record<string, string> | undefined,
  labelOf: (providerId: string) => string,
): Msg {
  const d = gap.detail ?? {};
  switch (gap.gap_type) {
    case "presence": {
      const cov = num(d, "coverage") ?? 0;
      if (d.scope === "provider") {
        const ai = labelOf(String(d.provider_id ?? ""));
        return cov === 0
          ? { key: "dashboard.why.presence.providerNone", vars: { ai } }
          : { key: "dashboard.why.presence.provider", vars: { ai, freq: freq(cov, t) } };
      }
      if (d.scope === "intent") {
        const exampleKey = INTENT_EXAMPLE[String(d.intent_type ?? "")];
        if (!exampleKey) return { key: "dashboard.why.presence.intentGeneric", vars: { freq: freq(cov, t) } };
        const example = t(exampleKey);
        return cov === 0
          ? { key: "dashboard.why.presence.intentNone", vars: { example } }
          : { key: "dashboard.why.presence.intent", vars: { example, freq: freq(cov, t) } };
      }
      return cov === 0
        ? { key: "dashboard.why.presence.overallNone" }
        : { key: "dashboard.why.presence.overall", vars: { freq: freq(cov, t) } };
    }
    case "prominence":
      return { key: "dashboard.why.prominence", vars: { rank: wholeRank(num(d, "mean_rank") ?? 1) } };
    case "competitive": {
      const id = String(d.competitor_id ?? "");
      const competitor = entities?.[id] ?? humanizeId(id);
      return { key: (num(d, "beat_rate") ?? 0) >= 0.5 ? "dashboard.why.competitive" : "dashboard.why.competitiveSome", vars: { competitor } };
    }
    case "representation": {
      if (typeof d.fact === "string") {
        return { key: "dashboard.why.fact", vars: { wrong: num(d, "wrong_count") ?? 0, stated: num(d, "stated_count") ?? 0 } };
      }
      const rate = num(d, "disagreement_rate") ?? 0;
      const mixed = d.disagree_with_each_other === true;
      if (rate > 0 && mixed) return { key: "dashboard.why.representationBoth", vars: { freq: freq(rate, t) } };
      if (rate > 0) return { key: "dashboard.why.representation", vars: { freq: freq(rate, t) } };
      return { key: "dashboard.why.representationMixed" };
    }
    case "source":
      return {
        key: "dashboard.why.source",
        vars: { k: num(d, "non_mentioning_count") ?? 0, n: num(d, "dominant_source_count") ?? 0 },
      };
    default:
      return { key: "dashboard.why.unknown" };
  }
}

/** Where a gap applies. The raw question-type code never shows here (it is in `gapNumberPairs`). */
export function gapScopeText(
  gap: Gap,
  t: TFunction,
  entities: Record<string, string> | undefined,
  labelOf: (providerId: string) => string,
): string {
  const d = gap.detail ?? {};
  if (gap.gap_type === "competitive" && typeof d.competitor_id === "string") {
    return t("dashboard.gaps.scope.competitor", { name: entities?.[d.competitor_id] ?? humanizeId(d.competitor_id) });
  }
  if (typeof d.fact === "string") return factName(d.fact, t);
  if (d.scope === "overall") return t("dashboard.gaps.scope.overall");
  if (d.scope === "provider") return t("dashboard.gaps.scope.provider", { ai: labelOf(String(d.provider_id ?? "")) });
  if (d.scope === "intent") {
    const exampleKey = INTENT_EXAMPLE[String(d.intent_type ?? "")];
    return exampleKey ? t("dashboard.gaps.scope.intent", { intent: t(exampleKey) }) : t("dashboard.gaps.scope.overall");
  }
  if (gap.gap_type === "prominence") return t("dashboard.gaps.scope.mentions");
  return t("dashboard.gaps.scope.other");
}

/** Key numbers of a gap as [label, value] pairs (Analytical view). */
export function gapNumberPairs(gap: Gap, t: TFunction, fmt: Formatter): [string, string][] {
  const d = gap.detail ?? {};
  const out: [string, string][] = [];
  const pct = (x: number) => fmt.percent(x, 1);
  if (d.scope === "intent" && typeof d.intent_type === "string") {
    out.push([t("dashboard.gaps.num.intent"), d.intent_type]);
  }
  const coverage = num(d, "coverage");
  if (coverage !== undefined) out.push([t("dashboard.gaps.num.coverage"), pct(coverage)]);
  const meanRank = num(d, "mean_rank");
  if (meanRank !== undefined) out.push([t("dashboard.gaps.num.meanRank"), fmt.number(meanRank, 1)]);
  const co = num(d, "co_occurrence_rate");
  if (co !== undefined) out.push([t("dashboard.gaps.num.co"), pct(co)]);
  const beat = num(d, "beat_rate");
  if (beat !== undefined) out.push([t("dashboard.gaps.num.beat"), pct(beat)]);
  const dis = num(d, "disagreement_rate");
  if (dis !== undefined) out.push([t("dashboard.gaps.num.disagree"), pct(dis)]);
  const missing = num(d, "non_mentioning_count");
  const dominant = num(d, "dominant_source_count");
  if (missing !== undefined && dominant !== undefined) {
    out.push([t("dashboard.gaps.num.sources"), `${fmt.number(missing)}/${fmt.number(dominant)}`]);
  }
  return out;
}

const GAP_TYPE_KEY: Record<string, MessageKey> = {
  presence: "dashboard.gaps.type.presence",
  prominence: "dashboard.gaps.type.prominence",
  competitive: "dashboard.gaps.type.competitive",
  representation: "dashboard.gaps.type.representation",
  source: "dashboard.gaps.type.source",
};

export function gapTypeText(gapType: string, t: TFunction): string {
  const key = GAP_TYPE_KEY[gapType];
  return key ? t(key) : humanizeId(gapType);
}

export interface MentionRow {
  id: string;
  name: string;
  isSelf: boolean;
  mentioning: number;
  first: number;
}

/** Mention-frequency rows for "Who AI recommends instead" (CompetitorBars), most-named first;
 * null when there is nothing to compare (no summary, or fewer than two entities). */
export function mentionRows(
  summary: MentionSummary | undefined,
  entities: Record<string, string> | undefined,
  selfName: string,
): MentionRow[] | null {
  if (!summary || !summary.entities || summary.total_answers <= 0) return null;
  const rows: MentionRow[] = Object.entries(summary.entities)
    .map(([id, c]) => ({
      id,
      name: id === "self" ? (entities?.self ?? selfName) : (entities?.[id] ?? humanizeId(id)),
      isSelf: id === "self",
      mentioning: c.answers_mentioning ?? 0,
      first: c.answers_ranked_first ?? 0,
    }))
    // Most-named first; ties keep "you" on top, then by name, so the order never jumps.
    .sort(
      (a, b) =>
        b.mentioning - a.mentioning ||
        b.first - a.first ||
        Number(b.isSelf) - Number(a.isSelf) ||
        a.name.localeCompare(b.name),
    );
  return rows.length < 2 ? null : rows;
}
