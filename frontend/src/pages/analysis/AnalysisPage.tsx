// Analysis: is AI saying your name more often than before? Every check is a tree; drag along them and the big one beside
// the page grows or drops its branches to match.
import { useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { BrandStage } from "../../brand/BrandStage";
import { useTreeHistory } from "../../brand/useHistory";
import { AdmissionBanner } from "../../components/AdmissionBanner";
import { usePublishMarkers } from "../../components/campaign/usePublishMarkers";
import { CollapsibleSection } from "../../components/CollapsibleSection";
import { useShortDate } from "../../components/dashboard/helpers";
import { ImpactCard } from "../../components/dashboard/ImpactCard";
import { CHANGE_KEY, headline, isBreak, viDigits } from "../../components/dashboard/visibility";
import { VisibilityTables } from "../../components/dashboard/VisibilityTables";
import { EmptyState } from "../../components/EmptyState";
import { unpinnedPublishes } from "../../components/experiments/experimentModel";
import { useFixes } from "../../components/experiments/useFixes";
import { MetricCards } from "../../components/MetricCards";
import { ModuleShell } from "../../components/module/ModuleShell";
import { ProviderTable } from "../../components/ProviderTable";
import { RunRequests } from "../../components/RunRequests";
import { SchedulePanel } from "../../components/SchedulePanel";
import { TrendChart } from "../../components/TrendChart";
import { treeCounts } from "../../tree/model";
import { useIntentLabel } from "../../format";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details, useDetails } from "../../settings/details";
import { brandPath } from "../../shell/paths";
import { useBrandData } from "../brand/BrandContext";
import { Timeline } from "./Timeline";
import "../../styles/analysis.css";

const OVERALL: Record<string, MessageKey> = {
  rose_after: "analysis.overall.up",
  improving: "analysis.overall.rising",
  leaning_up: "analysis.overall.leaningUp",
  no_detectable_change: "analysis.overall.same",
  no_clear_trend: "analysis.overall.same",
  leaning_down: "analysis.overall.leaningDown",
  declining: "analysis.overall.falling",
  fell_after: "analysis.overall.down",
  not_named: "analysis.overall.notNamed",
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** One row per group: how many of its answers said your name, as words and as a bar. */
function Shares({ title, rows }: { title: string; rows: { id: string; label: string; named: number; answers: number }[] }) {
  const t = useT();
  const fmt = useFormat();
  if (rows.length === 0) return null;
  return (
    <section className="shares" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <span>{r.label}</span>
            <span className="num">{t("analysis.share", { named: fmt.number(r.named), answers: fmt.number(r.answers) })}</span>
            <span className="shares-bar" aria-hidden="true">
              <i style={{ width: `${r.answers ? (100 * r.named) / r.answers : 0}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AnalysisPage() {
  const t = useT();
  const fmt = useFormat();
  const shortDate = useShortDate();
  const intentLabel = useIntentLabel();
  const { showDetails } = useDetails();
  const { brandKey, latest, history, labelOf, providers, questions, status } = useBrandData();
  const { hash } = useLocation();
  const publishMarkers = usePublishMarkers(brandKey);
  const { entries, pins } = useFixes(brandKey, latest?.run_id, history);
  const [params, setParams] = useSearchParams();

  const all = useMemo(() => (history.length ? history : latest ? [latest] : []), [history, latest]);
  // Practice checks and real ones aren't the same thing, so only one kind shows at a time.
  const sameKind = useMemo(() => all.filter((s) => s.data_origin === latest?.data_origin), [all, latest]);
  const hidden = all.length - sameKind.length;
  const checks = params.get("all") === "1" ? all : sameKind;
  const found = checks.findIndex((s) => s.run_id === params.get("check"));
  const at = found >= 0 ? found : checks.length - 1;
  const selected = checks[at] ?? null;
  const models = useTreeHistory(brandKey, checks, labelOf);
  const model = selected ? models.get(selected.run_id) : undefined;

  const set = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  // Links to analysis#schedule arrive before the page has its content.
  useEffect(() => {
    if (status === "ready" && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [status, hash]);

  if (!latest || !selected)
    return (
      <ModuleShell section="analysis" title={t("analysis.title")}>
        <EmptyState
          icon="chart"
          title={t("analysis.empty.title")}
          body={t("analysis.empty.body")}
          primary={
            <Link to={brandPath(brandKey, "check")} className="btn btn-primary">
              {t("analysis.empty.cta")}
            </Link>
          }
        />
      </ModuleShell>
    );

  const verdict = latest.trend_verdict_v2;
  const overall = OVERALL[verdict?.status ?? ""] ?? "analysis.overall.tooSoon";
  const head = headline(selected);
  const score = fmt.number(Number(head.value.toFixed(viDigits(head.value))));
  const change = selected.trend_verdict_v2?.comparison;
  const counts = model ? treeCounts(model) : null;
  const m = selected.metrics_v2;
  const ai = Object.entries(m?.per_provider ?? {}).map(([id, g]) => ({ id, label: labelOf(id), named: g.named, answers: g.answers }));
  const kinds = Object.entries(m?.per_intent ?? {})
    .map(([id, g]) => ({ id, label: intentLabel(id), named: g.named, answers: g.answers }))
    .sort((a, b) => b.named / (b.answers || 1) - a.named / (a.answers || 1));

  return (
    <ModuleShell
      section="analysis"
      title={t("analysis.title")}
      blurb={t(overall, { n: fmt.number(verdict?.n_points ?? checks.length) })}
      wall={
        <BrandStage
          model={model}
          score={head.value}
          range={[head.lo, head.hi]}
          names={selected.entities}
          note={<p className="label-where">{t("analysis.checkOf", { date: fmt.date(selected.collection_completed_at) })}</p>}
        />
      }
      actions={
        <Link to={brandPath(brandKey, "check")} className="btn btn-primary">
          {t("analysis.again")}
        </Link>
      }
    >
      <section className="panel" aria-labelledby="time-title">
        <Timeline checks={checks} models={models} at={at} onPick={(i) => set("check", i === checks.length - 1 ? null : checks[i].run_id)} />
        <p className="small">
          {t(checks.length > 1 ? "analysis.drag" : "analysis.one")} {checks.some((s, i) => i > 0 && isBreak(checks[i - 1], s)) && t("analysis.break")}{" "}
          {hidden > 0 && (
            <button type="button" className="link-quiet" onClick={() => set("all", checks === all ? null : "1")}>
              {t.n(checks === all ? "analysis.hidePractice" : "analysis.showPractice", hidden, { n: fmt.number(hidden) })}
            </button>
          )}
        </p>
        <div className="that-day">
          <div>
            <h2 id="time-title">{t("analysis.checkOf", { date: fmt.date(selected.collection_completed_at) })}</h2>
            {selected.data_origin !== "live" && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
          </div>
          <div>
            {counts && <p className="that-day-count">{t("analysis.named", { named: fmt.number(counts.named), answers: fmt.number(counts.answers) })}</p>}
            <p>{t("analysis.range", { score, lo: fmt.number(Math.round(head.lo)), hi: fmt.number(Math.round(head.hi)) })}</p>
            {change && (
              <p>
                <b>{t(CHANGE_KEY[change.verdict])}</b> {change.mde !== null && t("analysis.mde", { mde: fmt.number(Math.ceil(change.mde)) })}
              </p>
            )}
            <Link to={`${brandPath(brandKey, "answers")}?run=${encodeURIComponent(selected.run_id)}`} className="link-arrow">
              <span>{t("analysis.read")}</span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <div className="shares-pair">
        <Shares title={t("analysis.byAi", { date: shortDate(selected.collection_completed_at) })} rows={ai} />
        <Shares title={t("analysis.byKind")} rows={kinds} />
      </div>

      <ImpactCard brandKey={brandKey} items={entries} entities={latest.entities} />

      <SchedulePanel brandKey={brandKey} providers={providers} questions={questions} />

      {!showDetails && <p className="small muted">{t("analysis.moreHint")}</p>}
      <Details block>
        <section className="panel" aria-labelledby="analysis-trend-title">
          <h2 id="analysis-trend-title">{t("dashboard.trend.title")}</h2>
          <TrendChart snapshots={all} currentRunId={selected.run_id} labelOf={labelOf} events={unpinnedPublishes(publishMarkers, entries)} fixes={pins} />
        </section>

        <CollapsibleSection id="analysis-deeper" title={t("analysis.figures")} summary={t("modules.analysis.deeper.summary")}>
          <p className="lede">{t("dashboard.details.intro")}</p>
          <h3>{t("modules.analysis.deeper.facts")}</h3>
          <dl className="kvs card">
            <Fact label={t("dashboard.details.runId")}>
              <code>{selected.run_id}</code>
            </Fact>
            <Fact label={t("dashboard.details.checkedOn")}>{fmt.date(selected.collection_completed_at)}</Fact>
            <Fact label={t("dashboard.details.scored")}>{fmt.number(selected.observation_count)}</Fact>
            <Fact label={t("dashboard.details.mentioning")}>{fmt.number(selected.mentioned_count)}</Fact>
            <Fact label={t("dashboard.details.unscored")}>{fmt.number(selected.unscored_observation_count ?? 0)}</Fact>
            <Fact label={t("dashboard.details.clusters")}>{fmt.number(selected.cluster_count)}</Fact>
            <Fact label={t("dashboard.details.samples")}>{fmt.number(selected.sampling_config?.samples_per_query ?? 0)}</Fact>
          </dl>
          {m && <VisibilityTables m={m} entities={selected.entities} labelOf={labelOf} brandKey={brandKey} runId={selected.run_id} />}
          <h3>{t(m ? "dashboard.v2.legacyTitle" : "dashboard.details.metrics")}</h3>
          <MetricCards analysis={selected.analysis_result} />
          <h3>{t("dashboard.details.admission")}</h3>
          <AdmissionBanner admission={selected.admission} runStatus={selected.status} labelOf={labelOf} />
          <h3>{t("dashboard.details.perAi")}</h3>
          <ProviderTable providers={selected.analysis_result.per_provider_coverage ?? []} labelOf={labelOf} />
          <RunRequests key={selected.run_id} brandKey={brandKey} runId={selected.run_id} />
        </CollapsibleSection>
      </Details>
    </ModuleShell>
  );
}
