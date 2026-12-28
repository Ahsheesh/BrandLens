// How one fix is put into words: what to do, why, how much it could help and how long it takes.
import type { Observation, Recommendation } from "../../api/types";
import type { BoardCard } from "../../components/board/boardModel";
import { effortWordKey, impactOf, localizeReasoningParams, plainFinding, plainWhy, reasoningMessages } from "../../components/board/recView";
import type { Msg } from "../../components/board/recView";
import { actionCopy, actionTitle } from "../../components/dashboard/actions";
import { gapsHref } from "../../components/module/modules";
import type { Formatter, TFunction } from "../../i18n";

export interface MoveWords {
  title: string;
  why: Msg;
  gain: string;
  /** The estimate in points, for the Analytical view. */
  detail: string | null;
  effort: string;
  steps: string[];
  reasoning: Msg[];
  /** The engine's own English sentence, used when there is no translation for it. */
  english: string | null;
  /** The answers this fix came from. */
  evidenceHref: string;
  evidence: string[];
}

export interface WordsContext {
  t: TFunction;
  fmt: Formatter;
  labelOf: (providerId: string) => string;
  entities: Record<string, string> | undefined;
  observations: ReadonlyMap<string, Observation> | null;
  brandKey: string;
  runId: string | null;
}

function reasoningOf(rec: Recommendation, { t, fmt, labelOf }: WordsContext) {
  const messages = reasoningMessages(rec, (p) => localizeReasoningParams(p, t, fmt, labelOf));
  return { reasoning: messages ?? [], english: messages ? null : rec.reasoning || null };
}

export function moveWords(card: BoardCard, ctx: WordsContext): MoveWords | null {
  const s = card.suggestion;
  if (!s) return null;
  const { t, fmt, labelOf, entities, observations, brandKey, runId } = ctx;
  const rec = s.lead;
  const gap = s.gaps.find((g) => g.gap_id === rec.gap_id) ?? s.gaps[0] ?? null;
  const impact = impactOf(
    rec.delta_composite,
    gap?.gap_type,
    rec.reasoning_params?.assumption_key,
    rec.expected_gain_vi != null ? { gain: rec.expected_gain_vi, belowMde: rec.below_mde } : undefined,
  );

  let gain: string;
  let detail: string | null = null;
  if (impact.kind === "points") {
    const [big, good] = impact.v2 ? [5, 2] : [10, 3];
    gain = t(impact.n >= big ? "fixes.gain.big" : impact.n >= good ? "fixes.gain.good" : "fixes.gain.small");
    detail = t("fixes.gain.points", { n: fmt.number(impact.n, 1) });
  } else if (impact.kind === "belowMde") {
    gain = t("fixes.gain.tiny");
    detail = t("fixes.gain.points", { n: fmt.number(impact.n, 1) });
  } else if (impact.kind === "small") gain = t("fixes.gain.small");
  else if (impact.kind === "flat") gain = t("fixes.gain.tiny");
  else gain = t(impact.reason === "source" ? "fixes.gain.source" : "fixes.gain.describe");

  return {
    title: actionTitle(card.action, card.competitor, t),
    why: (gap ? (plainWhy(gap, observations, entities, labelOf) ?? plainFinding(gap, t, entities, labelOf)) : null) ?? { key: "board.finding.unknown" },
    gain,
    detail,
    effort: t(effortWordKey(rec.effort)),
    steps: actionCopy(card.action)?.steps.map((k) => t(k)) ?? [],
    ...reasoningOf(rec, ctx),
    evidenceHref: s.gaps.length > 1 || !gap ? gapsHref(brandKey, { runId: runId ?? undefined, refs: s.refs }) : gapsHref(brandKey, { gapId: gap.gap_id, runId: runId ?? undefined }),
    evidence: s.refs.length ? s.refs : (gap?.evidence_refs ?? []),
  };
}
