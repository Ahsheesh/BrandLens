import type { ReactNode } from "react";
import { AdmissionBanner } from "../../components/AdmissionBanner";
import { CollapsibleSection } from "../../components/CollapsibleSection";
import { MetricCards } from "../../components/MetricCards";
import { ModuleShell } from "../../components/module/ModuleShell";
import { ProviderTable } from "../../components/ProviderTable";
import { RunPanel } from "../../components/RunPanel";
import { RunRequests } from "../../components/RunRequests";
import { SchedulePanel } from "../../components/SchedulePanel";
import { TrendChart } from "../../components/TrendChart";
import { useFixes } from "../../components/experiments/useFixes";
import { usePublishMarkers } from "../../components/campaign/usePublishMarkers";
import { HonestyBanners } from "../../components/dashboard/Banners";
import { CompetitorBars } from "../../components/dashboard/CompetitorBars";
import { ImpactCard } from "../../components/dashboard/ImpactCard";
import { VisibilityTables } from "../../components/dashboard/VisibilityTables";
import { RivalSuggestions } from "../../components/dashboard/RivalSuggestions";
import { ScoreHero } from "../../components/dashboard/ScoreHero";
import { unpinnedPublishes } from "../../components/experiments/experimentModel";
import { useListFormat } from "../../components/dashboard/helpers";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { Reveal } from "../../components/ui/Reveal";
import { useBrandData } from "./BrandContext";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kv">
      <dt className="kv-label">{label}</dt>
      <dd className="kv-value">{children}</dd>
    </div>
  );
}

/**
 * Analysis: how visible the brand is now (ScoreHero), a one-line way to run a new check (RunPanel),
 * the score over time with its AC-8 verdict (TrendChart) and who AI recommends instead. The
 * diagnostics behind it all (run ID, scores, ranges, per-AI table) are one collapsed "Deeper
 * numbers" section that only the Analytical view shows.
 */
export function AnalysisModule() {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const { brandKey, brandName, latest: snapshot, history, questions, providers, labelOf, reload } = useBrandData();

  const publishMarkers = usePublishMarkers(brandKey);
  const { entries, pins } = useFixes(brandKey, snapshot?.run_id, history);
  const idx = snapshot ? history.findIndex((s) => s.run_id === snapshot.run_id) : -1;
  const previous = idx > 0 ? history[idx - 1] : null;
  const askedIds = snapshot
    ? (snapshot.providers ?? snapshot.analysis_result.per_provider_coverage.map((p) => p.provider_id))
    : [];
  const analysisCount = history.length > 0 ? history.length : snapshot ? 1 : 0;

  return (
    <ModuleShell id="analysis">
      {snapshot && (
        <p className="analysis-meta">
          {snapshot.data_origin === "synthetic"
            ? t("dashboard.head.lastCheckedPractice", { when: fmt.relativeTime(snapshot.collection_completed_at) })
            : t("dashboard.head.lastChecked", { when: fmt.relativeTime(snapshot.collection_completed_at) })}
          <Details>
            {snapshot.data_origin !== "synthetic" && (
              <> · {t("dashboard.head.sources", { ais: list(askedIds.map(labelOf)) })}</>
            )}
          </Details>
        </p>
      )}

      <HonestyBanners snapshot={snapshot} questions={questions} brandKey={brandKey} labelOf={labelOf} />

      {/* The two main cards: where the brand stands, and running the next check. */}
      <div className="analysis-main">
        {snapshot ? (
          <ScoreHero snapshot={snapshot} previous={previous} />
        ) : (
          <div className="card empty-state dash-empty analysis-empty">
            <h2>{t("dashboard.empty.title")}</h2>
            <p>{t("dashboard.empty.body")}</p>
            <p className="muted">{t("modules.analysis.empty.body2")}</p>
          </div>
        )}
        <RunPanel brandKey={brandKey} providers={providers} questions={questions} hasData={!!snapshot} onComplete={reload} />
        <SchedulePanel brandKey={brandKey} providers={providers} questions={questions} />
      </div>

      {snapshot && <ImpactCard brandKey={brandKey} items={entries} entities={snapshot.entities} />}

      {snapshot && (
        <>
          <section className="card analysis-trend" aria-labelledby="analysis-trend-title">
            <div className="module-section-head">
              <div>
                <p className="eyebrow">{t("modules.analysis.trend.eyebrow")}</p>
                <h2 id="analysis-trend-title">{t("dashboard.trend.title")}</h2>
              </div>
              <Details>
                <span className="count">{t.n("dashboard.trend.count", analysisCount)}</span>
              </Details>
            </div>
            <TrendChart snapshots={history.length ? history : [snapshot]} currentRunId={snapshot.run_id} labelOf={labelOf} events={unpinnedPublishes(publishMarkers, entries)} fixes={pins} />
          </section>

          <Reveal>
            <section className="card analysis-who" aria-labelledby="analysis-who-title">
              <h2 id="analysis-who-title" className="analysis-who-title">
                {t("dashboard.who.title")}
              </h2>
              <CompetitorBars
                summary={snapshot.mention_summary}
                entities={snapshot.entities}
                selfName={brandName}
                metrics={snapshot.metrics_v2}
              />
              <RivalSuggestions brandKey={brandKey} version={snapshot.run_id} onTracked={reload} />
            </section>
          </Reveal>

          <Details block>
            <CollapsibleSection
              id="analysis-deeper"
              title={t("modules.analysis.deeper.title")}
              summary={t("modules.analysis.deeper.summary")}
            >
              <p className="section-note">{t("dashboard.details.intro")}</p>

              <h3 className="dash-sub">{t("modules.analysis.deeper.facts")}</h3>
              <dl className="card dash-facts">
                <Fact label={t("dashboard.details.runId")}>
                  <code>{snapshot.run_id}</code>
                </Fact>
                <Fact label={t("dashboard.details.checkedOn")}>{fmt.date(snapshot.collection_completed_at)}</Fact>
                <Fact label={t("dashboard.details.scored")}>{fmt.number(snapshot.observation_count)}</Fact>
                <Fact label={t("dashboard.details.mentioning")}>{fmt.number(snapshot.mentioned_count)}</Fact>
                <Fact label={t("dashboard.details.unscored")}>{fmt.number(snapshot.unscored_observation_count ?? 0)}</Fact>
                <Fact label={t("dashboard.details.clusters")}>{fmt.number(snapshot.cluster_count)}</Fact>
                <Fact label={t("dashboard.details.samples")}>{fmt.number(snapshot.sampling_config?.samples_per_query ?? 0)}</Fact>
              </dl>

              {snapshot.metrics_v2 && (
                <VisibilityTables
                  m={snapshot.metrics_v2}
                  entities={snapshot.entities}
                  labelOf={labelOf}
                  brandKey={brandKey}
                  runId={snapshot.run_id}
                />
              )}

              <h3 className="dash-sub">{t(snapshot.metrics_v2 ? "dashboard.v2.legacyTitle" : "dashboard.details.metrics")}</h3>
              <MetricCards analysis={snapshot.analysis_result} />

              <h3 className="dash-sub">{t("dashboard.details.admission")}</h3>
              <AdmissionBanner admission={snapshot.admission} runStatus={snapshot.status} labelOf={labelOf} />

              <h3 className="dash-sub">{t("dashboard.details.perAi")}</h3>
              <div className="card card-flush">
                <ProviderTable providers={snapshot.analysis_result.per_provider_coverage ?? []} labelOf={labelOf} />
              </div>

              <RunRequests key={snapshot.run_id} brandKey={brandKey} runId={snapshot.run_id} />
            </CollapsibleSection>
          </Details>
        </>
      )}
    </ModuleShell>
  );
}
