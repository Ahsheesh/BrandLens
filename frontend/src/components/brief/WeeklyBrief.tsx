import { useId } from "react";
import type { ReactNode } from "react";
import { getBrief } from "../../api/client";
import type { BriefChange, BriefProblem, BriefStep, WeeklyBrief as Brief } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { T, useFormat, useT } from "../../i18n";
import type { Formatter } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { plainFinding } from "../board/recView";
import { useFixTitle } from "../experiments/useFixTitle";
import { brandHref, experimentsHref, gapsHref, planHref, sourcesHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { hostOf } from "../sources/sourceModel";

/**
 * The first thing in a brand: what changed, what is wrong, and the one thing to do next. The
 * backend picks and orders everything with fixed rules (analysis/brief.py); this only words it.
 * Hidden until there is a first check, because until then the setup checklist says what to do.
 */
export function WeeklyBrief() {
  const t = useT();
  const id = useId();
  const { brandKey, latest } = useBrandData();
  const state = useAsync(() => getBrief(brandKey), [brandKey, latest?.run_id]);
  if (!latest) return null;
  // The brief is an extra: if it can't load, the modules below still say everything.
  if (state.status === "error") return null;
  const brief = state.status === "ready" ? state.data : null;
  if (brief?.next.kind === "first_run") return null;

  return (
    <section className="card brief" aria-labelledby={`${id}-title`} aria-busy={brief === null}>
      <div className="brief-head">
        <h2 id={`${id}-title`}>{t("experiments.brief.title")}</h2>
        {brief?.data_origin === "synthetic" && <span className="muted">{t("experiments.brief.practice")}</span>}
      </div>
      {brief && (
        <div className="brief-cols">
          <div>
            <h3 className="eyebrow">{t("experiments.brief.changed")}</h3>
            <ul>
              {brief.changed.map((c, i) => (
                <li key={i}>
                  <Change c={c} />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="eyebrow">{t("experiments.brief.wrong")}</h3>
            {brief.wrong.length === 0 ? (
              <p>{t("experiments.brief.nothingWrong")}</p>
            ) : (
              <ul>
                {brief.wrong.map((w, i) => (
                  <li key={i}>
                    <Problem w={w} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="brief-next">
            <h3 className="eyebrow">{t("experiments.brief.next")}</h3>
            <Next brief={brief} />
          </div>
        </div>
      )}
    </section>
  );
}

const points = (fmt: Formatter, x: number) => `${x > 0 ? "+" : ""}${fmt.number(x, 1)}`;

function Change({ c }: { c: BriefChange }) {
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

function Problem({ w }: { w: BriefProblem }) {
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

function Next({ brief }: { brief: Brief }) {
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
          {go(board, t("experiments.brief.next.seeSuggestion"))}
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
          {step.page
            ? go(`${sourcesHref(brandKey)}?page=${encodeURIComponent(step.page.page_id)}`, t("experiments.brief.next.seePage"))
            : go(board, t("experiments.brief.next.seeSuggestion"))}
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
