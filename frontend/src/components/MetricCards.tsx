// The older composite score and its three parts, for the Analytical view. Never shown without its range (PRD: a claim
// always carries its interval).
import type { AnalysisResult } from "../api/types";
import { useFormat, useT } from "../i18n";
import { InfoTip } from "./InfoTip";

export function MetricCards({ analysis }: { analysis: AnalysisResult }) {
  const t = useT();
  const fmt = useFormat();
  // composite_score, ci_low and ci_high are 0–100 points; the parts are 0–1 (api/types.ts).
  const pts = (x: number | null | undefined) => fmt.number(x ?? 0, 1);
  const pct = (x: number | null | undefined) => (x === null || x === undefined ? "—" : fmt.percent(x, 1));
  const unranked = analysis.prominence === null;
  const parts = [
    { label: t("dashboard.metrics.coverage"), value: pct(analysis.coverage), about: t("dashboard.metrics.coverageExplainer") },
    {
      label: t("dashboard.metrics.prominence"),
      value: unranked ? t("dashboard.metrics.prominenceUndefined") : pct(analysis.prominence),
      about: t(unranked ? "dashboard.metrics.prominenceUndefinedExplainer" : "dashboard.metrics.prominenceExplainer"),
    },
    { label: t("dashboard.metrics.sov"), value: pct(analysis.share_of_voice), about: t("dashboard.metrics.sovExplainer") },
  ];
  return (
    <div className="card">
      <dl className="kvs">
        <div>
          <dt>
            {t("dashboard.metrics.composite")} <InfoTip text={t("dashboard.metrics.compositeExplainer")} label={t("dashboard.metrics.composite")} />
          </dt>
          <dd className="num">{pts(analysis.composite_score)}</dd>
        </div>
        {parts.map((p) => (
          <div key={p.label}>
            <dt>
              {p.label} <InfoTip text={p.about} label={p.label} />
            </dt>
            <dd className="num">{p.value}</dd>
          </div>
        ))}
      </dl>
      <p className="small muted">
        {t("dashboard.metrics.ci", { lo: pts(analysis.ci_low), hi: pts(analysis.ci_high) })} ({t("dashboard.metrics.ciNote")}){unranked && ` · ${t("dashboard.metrics.renormalized")}`}
      </p>
    </div>
  );
}
