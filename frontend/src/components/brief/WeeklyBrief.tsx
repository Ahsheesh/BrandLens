import type { ReactNode } from "react";
import type { BriefChange, BriefProblem, BriefStep, WeeklyBrief as Brief } from "../../api/types";
import { brandPath } from "../../shell/paths";
// The lines of the weekly brief. The backend picks and orders everything with fixed rules
// (analysis/brief.py); these only word it. Home lays them out.
import { T, useFormat, useT } from "../../i18n";
import type { Formatter } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { plainFinding } from "../board/recView";
import { useFixTitle } from "../experiments/useFixTitle";
import { brandHref, experimentsHref, gapsHref, planHref, sourcesHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { hostOf } from "../sources/sourceModel";

const points = (fmt: Formatter, x: number) => `${x > 0 ? "+" : ""}${fmt.number(x, 1)}`;

export function Change({ c }: { c: BriefChange }) {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, latest } = useBrandData();
  const fixTitle = useFixTitle(latest?.entities);
  switch (c.kind) {
    case "first_check":
    case "no_recent_check":
      return t(`experiments.brief.change.${c.kind}`, { date: fmt.date(c.at) });
    case "experiment_decided":
      return (
        <>
          {t("experiments.brief.change.experiment", { title: fixTitle(c) })}{" "}
          <TransitionLink to={experimentsHref(brandKey, c.experiment_id)}>{t("experiments.brief.seeExperiment")}</TransitionLink>
        </>
      );
    case "visibility": {
      if (c.verdict === "not_named") return t("experiments.brief.change.not_named");
      if (c.verdict === "insufficient_data" || c.delta === null || !c.ci95) return t("experiments.brief.change.insufficient_data");
      // "Rose by 4" and "fell by 4" carry the direction in the word; the range keeps its signs.
      const plain = c.verdict === "rose_after" || c.verdict === "fell_after";
      const flip = c.verdict === "fell_after" ? -1 : 1;
      const [lo, hi] = flip < 0 ? [-c.ci95[1], -c.ci95[0]] : c.ci95;
      const show = (x: number) => (plain ? fmt.number(x, 1) : points(fmt, x));
      return t(`experiments.brief.change.${c.verdict}`, { delta: show(flip * c.delta), lo: show(lo), hi: show(hi), date: fmt.date(c.from_at) });
    }
  }
}

export function Problem({ w }: { w: BriefProblem }) {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, latest, labelOf } = useBrandData();
  switch (w.kind) {
    case "check_failed":
    case "check_incomplete":
      return t(`experiments.brief.wrong.${w.kind}`, { date: fmt.date(w.at) });
    case "check_skipped":
      return t(w.outcome === "skipped_quota" ? "experiments.brief.wrong.skipped_quota" : "experiments.brief.wrong.skipped_providers", { date: fmt.date(w.at) });
    case "page":
      return t("experiments.brief.wrong.page", { page: hostOf(w.page.url) });
    default: {
      const f = plainFinding(w.gap, t, latest?.entities, labelOf);
      return (
        <TransitionLink to={gapsHref(brandKey, { gapId: w.gap.gap_id })}>
          <T k={f.key} vars={f.vars} />
        </TransitionLink>
      );
    }
  }
}

function Step({ title, why, children }: { title: string; why: ReactNode; children?: ReactNode }) {
  return (
    <>
      <p className="brief-step">{title}</p>
      <p>{why}</p>
      {children && <p className="brief-actions">{children}</p>}
    </>
  );
}

export function Next({ brief }: { brief: Brief }) {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, latest } = useBrandData();
  const fixTitle = useFixTitle(latest?.entities);
  const step: BriefStep = brief.next;
  const go = (to: string, label: string, main = true) => (
    <TransitionLink to={to} className={main ? "btn btn-primary btn-small" : "link-quiet"}>
      {label}
    </TransitionLink>
  );
  const nextCheck = (at: string | null) => at && <> {t("experiments.brief.next.nextCheck", { date: fmt.date(at) })}</>;
  const board = brandHref(brandKey, "recommendations");
  const analysis = brandHref(brandKey, "analysis");
  // Autopilot opens on this very fix and writes it.
  const auto = (recommendation: string) => `${brandPath(brandKey, "fixes")}?auto=1&fix=${encodeURIComponent(recommendation)}`;

  switch (step.kind) {
    case "first_run":
      return null;
    case "repair_checks":
      return (
        <Step title={t("experiments.brief.next.repair")} why={t("experiments.brief.next.repairWhy")}>
          {go(step.problem === "check_skipped" ? `${analysis}#schedule` : analysis, t("experiments.brief.next.repairCta"))}
        </Step>
      );
    case "correct_fact":
      return (
        <Step title={fixTitle(step)} why={t("experiments.brief.next.factWhy")}>
          {go(auto(step.recommendation_id), t("hub.next.auto"))}
          {go(board, t("experiments.brief.next.seeSuggestion"), false)}
        </Step>
      );
    case "experiment_fix":
      return (
        <Step title={t("experiments.brief.next.fixNow")} why={t("experiments.brief.next.fixNowWhy", { title: fixTitle(step) })}>
          {go(experimentsHref(brandKey, step.experiment_id), t("experiments.brief.seeExperiment"))}
        </Step>
      );
    case "experiment_check":
      return (
        <Step title={t("experiments.brief.next.moreChecks")} why={t("experiments.brief.next.moreChecksWhy")}>
          {go(analysis, t("experiments.brief.next.repairCta"))}
          {go(experimentsHref(brandKey, step.experiment_id), t("experiments.brief.seeExperiment"), false)}
        </Step>
      );
    case "wait_experiment":
      return (
        <Step title={t("experiments.brief.next.waitTest")} why={<>{t("experiments.brief.next.waitTestWhy")}{nextCheck(step.next_check_at)}</>}>
          {go(experimentsHref(brandKey, step.experiment_id), t("experiments.brief.seeExperiment"), false)}
        </Step>
      );
    case "suggestion": {
      const gain = step.expected_gain_vi;
      const why = (
        <>
          {gain !== null && t(step.below_mde ? "experiments.brief.next.gainSmall" : "experiments.brief.next.gain", { gain: fmt.number(gain, 1) })}
          {step.page && <> {t("experiments.brief.next.page", { k: fmt.number(step.page.questions_cited), n: fmt.number(step.page.question_count) })}</>}
        </>
      );
      return (
        <Step title={fixTitle(step)} why={why}>
          {step.page ? (
            <>
              {go(`${sourcesHref(brandKey)}?page=${encodeURIComponent(step.page.page_id)}`, t("experiments.brief.next.seePage"))}
              {go(auto(step.recommendation_id), t("hub.next.auto"), false)}
            </>
          ) : (
            <>
              {go(auto(step.recommendation_id), t("hub.next.auto"))}
              {go(board, t("experiments.brief.next.seeSuggestion"), false)}
            </>
          )}
          {go(planHref(brandKey, "answers", step.recommendation_id), t("experiments.test"), false)}
        </Step>
      );
    }
    case "page":
      return (
        <Step
          title={fixTitle({ action: "get_listed_on_page", competitor_id: null, page_url: step.page.url })}
          why={t("experiments.brief.next.page", { k: fmt.number(step.page.questions_cited), n: fmt.number(step.page.question_count) })}
        >
          {go(`${sourcesHref(brandKey)}?page=${encodeURIComponent(step.page.page_id)}`, t("experiments.brief.next.seePage"))}
          {go(planHref(brandKey, "web", step.page.recommendation_id), t("experiments.test"), false)}
        </Step>
      );
    case "wait":
      return <Step title={t("experiments.brief.next.nothing")} why={<>{t("experiments.brief.next.nothingWhy")}{nextCheck(step.next_check_at)}</>} />;
  }
}
