import { useId } from "react";
import type { ImpactEntry } from "../../api/types";
import { T, useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { actionTitle } from "./actions";
import { verdictPill } from "../experiments/experimentModel";
import { experimentsHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { verdictTone } from "./visibility";

function Entry({ e, brandKey, entities }: { e: ImpactEntry; brandKey: string; entities?: Record<string, string> }) {
  const t = useT();
  const fmt = useFormat();
  const ev = e.evaluation;
  const p = ev.primary;
  const competitor = e.competitor_id ? (entities?.[e.competitor_id] ?? e.competitor_id) : null;
  // A planned test of this fix has its own, stricter result: showing a second verdict here, from
  // the first check alone, could contradict it.
  if (e.experiment_id)
    return (
      <li className="impact-row">
        <div className="impact-row-top">
          <span className="impact-action">{actionTitle(e.action, competitor, t)}</span>
          <span className="status-pill" data-tone="muted">
            {t("experiments.impact.partOf")}
          </span>
        </div>
        <p className="muted small">
          {t(e.source === "campaign" ? "dashboard.impact.doneCampaign" : "dashboard.impact.done", { date: fmt.date(e.done_at) })}
          {" · "}
          <TransitionLink to={experimentsHref(brandKey, e.experiment_id)}>{t("experiments.impact.see")}</TransitionLink>
        </p>
      </li>
    );
  return (
    <li className="impact-row">
      <div className="impact-row-top">
        <span className="impact-action">{actionTitle(e.action, competitor, t)}</span>
        <span className="status-pill" data-tone={verdictTone(ev.status)}>
          <T k={verdictPill(ev.status)} />
        </span>
      </div>
      <p className="muted small">
        {t(e.source === "campaign" ? "dashboard.impact.doneCampaign" : "dashboard.impact.done", { date: fmt.date(e.done_at) })}
        {e.closed_at && <> · {t("dashboard.impact.reopened")}</>}
      </p>
      {ev.basis === "overall" && <p className="muted small">{t("dashboard.impact.basisOverall")}</p>}
      {ev.status === "baseline_reused" && <p className="muted small">{t("dashboard.impact.baselineReused")}</p>}
      <Details>
        {p && p.delta != null && p.ci95 && (
          <p className="small impact-detail">
            {t(p.mde == null ? "dashboard.impact.detailNoMde" : "dashboard.impact.detail", {
              before: fmt.number(p.vi_before ?? 0, 1),
              after: fmt.number(p.vi_after ?? 0, 1),
              delta: fmt.number(p.delta, 1),
              lo: fmt.number(p.ci95[0], 1),
              hi: fmt.number(p.ci95[1], 1),
              q: p.questions,
              mde: fmt.number(p.mde ?? 0, 1),
            })}
          </p>
        )}
        <ul className="impact-checks small muted">
          {ev.untargeted?.difference_in_differences != null && ev.untargeted.difference_ci95 && (
            <li>
              {t("dashboard.impact.untargeted", {
                delta: fmt.number(ev.untargeted.delta ?? 0, 1),
                did: fmt.number(ev.untargeted.difference_in_differences, 1),
                lo: fmt.number(ev.untargeted.difference_ci95[0], 1),
                hi: fmt.number(ev.untargeted.difference_ci95[1], 1),
              })}
            </li>
          )}
          {ev.latest_reading?.delta != null && ev.latest_reading.ci95 && (
            <li>
              {t("dashboard.impact.latest", {
                delta: fmt.number(ev.latest_reading.delta, 1),
                lo: fmt.number(ev.latest_reading.ci95[0], 1),
                hi: fmt.number(ev.latest_reading.ci95[1], 1),
              })}
            </li>
          )}
          {ev.market_drift != null && <li>{t("dashboard.impact.drift", { drift: fmt.number(ev.market_drift, 1) })}</li>}
          {ev.placebo && ev.placebo.pairs > 0 && (
            <li>{t("dashboard.impact.placebo", { fired: ev.placebo.fired, pairs: ev.placebo.pairs })}</li>
          )}
          {ev.prediction_check?.expected_gain_vi != null && ev.prediction_check.measured_overall != null && (
            <li>
              {t("dashboard.impact.prediction", {
                expected: fmt.number(ev.prediction_check.expected_gain_vi, 1),
                measured: fmt.number(ev.prediction_check.measured_overall, 1),
              })}
            </li>
          )}
          {ev.confounded_by && ev.confounded_by.length > 0 && <li>{t.n("dashboard.impact.confoundedBy", ev.confounded_by.length)}</li>}
        </ul>
      </Details>
    </li>
  );
}

/**
 * "Did it work?" — every action marked done (by hand on the board, or by a Campaign Studio publish)
 * with what the next checks measured: the change in your Visibility Index on the questions it was
 * meant to help, as a plain verdict that never claims cause ("rose after", not "worked"). The numbers,
 * the noise checks and the prediction it is compared against are Analytical view.
 */
export function ImpactCard({ brandKey, items, entities }: { brandKey: string; items: ImpactEntry[]; entities?: Record<string, string> }) {
  const t = useT();
  const headingId = useId();
  if (items.length === 0) return null;
  const entries = [...items].sort((a, b) => b.done_at.localeCompare(a.done_at));
  return (
    <section className="card impact-card" aria-labelledby={headingId}>
      <p className="eyebrow">{t("dashboard.impact.eyebrow")}</p>
      <h2 id={headingId} className="cs-subhead">
        {t("dashboard.impact.title")}
      </h2>
      <p className="section-note">{t("dashboard.impact.intro")}</p>
      <ul className="impact-list">
        {entries.map((e) => (
          <Entry key={e.ledger_id} e={e} brandKey={brandKey} entities={entities} />
        ))}
      </ul>
    </section>
  );
}
