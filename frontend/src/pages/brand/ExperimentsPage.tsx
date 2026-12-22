import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getSchedule, listExperiments } from "../../api/client";
import type { Experiment } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { EmptyState } from "../../components/EmptyState";
import { ExperimentCard } from "../../components/experiments/ExperimentCard";
import { sortExperiments } from "../../components/experiments/experimentModel";
import { PlanForm } from "../../components/experiments/PlanForm";
import { ModuleShell } from "../../components/module/ModuleShell";
import { brandHref } from "../../components/module/modules";
import { TransitionLink } from "../../components/module/transition";
import { useT } from "../../i18n";
import { scrollBehavior } from "../../settings/motion";
import { useBrandData } from "./BrandContext";

/**
 * Planned experiments: one fix each, checked before and after on locked questions. The URL is the
 * state: ?plan=<recommendation>&surface=answers|web plans a new one, ?show=<id> points at one.
 */
export function ExperimentsPage() {
  const t = useT();
  const { brandKey, latest, labelOf } = useBrandData();
  const [params, setParams] = useSearchParams();
  const planFor = params.get("plan");
  const surface = params.get("surface") === "web" ? "web" : "answers";
  const show = params.get("show");
  const [version, setVersion] = useState(0);
  const loaded = useAsync(() => listExperiments(brandKey), [brandKey, version]);
  const schedule = useAsync(() => getSchedule(brandKey), [brandKey]);
  // What the buttons on a card sent back, newer than the loaded list.
  const [changed, setChanged] = useState<Record<string, Experiment>>({});
  const list = loaded.status === "ready" ? loaded.data.map((e) => changed[e.experiment_id] ?? e) : null;
  const ready = list !== null;
  useEffect(() => {
    if (ready && show) document.getElementById(show)?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  }, [ready, show]);

  const entities = latest?.entities;

  return (
    <ModuleShell id="recommendations" sub={{ title: t("experiments.title"), blurb: t("experiments.blurb") }}>
      {planFor && (
        <PlanForm
          key={`${surface}|${planFor}`}
          brandKey={brandKey}
          surface={surface}
          recommendationId={planFor}
          entities={entities}
          onStarted={(id) => {
            setVersion((v) => v + 1);
            setParams({ show: id }, { replace: true });
          }}
          onCancel={() => setParams({}, { replace: true })}
        />
      )}
      {loaded.status === "error" && (
        <div className="alert alert-error" role="alert">
          {t("experiments.loadError")}
        </div>
      )}
      {loaded.status === "loading" && <p className="status">{t("experiments.loading")}</p>}
      {list?.length === 0 && !planFor && (
        <EmptyState
          title={t("experiments.empty.title")}
          body={t("experiments.empty.body")}
          primary={
            <TransitionLink to={brandHref(brandKey, "recommendations")} className="btn btn-primary">
              {t("experiments.empty.cta")}
            </TransitionLink>
          }
        />
      )}
      {list && list.length > 0 && (
        <section aria-labelledby="experiments-list">
          <h2 id="experiments-list" className="exp-list-title">
            {t("experiments.list.title")}
          </h2>
          {list.some((e) => e.surface === "web") && <p className="muted small">{t("experiments.webNote")}</p>}
          <ul className="exp-list">
            {sortExperiments(list).map((e) => (
              <ExperimentCard
                key={e.experiment_id}
                e={e}
                brandKey={brandKey}
                entities={entities}
                labelOf={labelOf}
                scheduled={schedule.status === "ready" ? !!schedule.data?.enabled : null}
                highlight={e.experiment_id === show}
                onChange={(next) => setChanged((c) => ({ ...c, [next.experiment_id]: next }))}
              />
            ))}
          </ul>
        </section>
      )}
    </ModuleShell>
  );
}
