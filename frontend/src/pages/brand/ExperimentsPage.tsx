import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getSchedule, listExperiments } from "../../api/client";
import type { Experiment } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { ExperimentCard } from "../../components/experiments/ExperimentCard";
import { isActive, sortExperiments, verdictPill } from "../../components/experiments/experimentModel";
import { PickFix } from "../../components/experiments/PickFix";
import { PlanForm } from "../../components/experiments/PlanForm";
import { TestLine } from "../../components/experiments/TestLine";
import { useFixTitle } from "../../components/experiments/useFixTitle";
import { experimentsHref } from "../../components/module/modules";
import { ModuleShell } from "../../components/module/ModuleShell";
import { Fold } from "../../components/ui/Fold";
import { useT } from "../../i18n";
import { brandPath } from "../../shell/paths";
import { PageLoading } from "../PageState";
import { useBrandData } from "./BrandContext";
import "../../styles/experiments.css";

const PICKS = 5;

/**
 * Tests of one fix each, checked before and after on locked questions. The address is the state:
 * ?plan=<recommendation>&surface=answers|web plans a new one, ?show=<id> opens one.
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
  // What the buttons on a test sent back, newer than the loaded list.
  const [changed, setChanged] = useState<Record<string, Experiment>>({});
  const [kept, setKept] = useState<Experiment[] | null>(null);
  if (loaded.status === "ready" && loaded.data !== kept) setKept(loaded.data);
  const list = kept ? sortExperiments(kept.map((e) => changed[e.experiment_id] ?? e)) : null;
  const open = list?.find((e) => e.experiment_id === show) ?? list?.[0];
  const entities = latest?.entities;
  // A fix already under test can't be planned a second time.
  const testing = new Set(list?.filter(isActive).map((e) => e.recommendation_id));
  // One row per kind of fix and rival: the first is the one the check ranked highest.
  const kinds = new Map(
    [...(latest?.recommendations ?? [])]
      .reverse()
      .filter((r) => !testing.has(r.recommendation_id))
      .map((r) => [`${r.action}|${String(latest!.gaps.find((g) => g.gap_id === r.gap_id)?.detail.competitor_id ?? "")}`, r]),
  );
  const fixes = [...kinds.values()].reverse().slice(0, PICKS);
  const pick = (lead: boolean) => <PickFix brandKey={brandKey} fixes={fixes} gaps={latest?.gaps ?? []} entities={entities} lead={lead} />;

  if (planFor)
    return (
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
    );

  if (open)
    return (
      <ExperimentCard
        key={open.experiment_id}
        e={open}
        brandKey={brandKey}
        entities={entities}
        labelOf={labelOf}
        scheduled={schedule.status === "ready" ? !!schedule.data?.enabled : null}
        onChange={(next) => setChanged((c) => ({ ...c, [next.experiment_id]: next }))}
      >
        {list!.length > 1 && <Others brandKey={brandKey} list={list!.filter((e) => e !== open)} entities={entities} />}
        {fixes.length > 0 && <Fold title={t("experiments.another")}>{pick(false)}</Fold>}
      </ExperimentCard>
    );

  return (
    <ModuleShell section="fixes" title={t("experiments.title")} blurb={t("experiments.blurb")}>
      {loaded.status === "error" && (
        <p className="alert alert-error" role="alert">
          {t("experiments.loadError")}
        </p>
      )}
      {!list && loaded.status === "loading" && <PageLoading words={t("experiments.loading")} />}
      {list && (
        <>
          <TestLine label={t("experiments.empty.example")} steps={(["before", "fix", "wait", "after"] as const).map((id) => ({ id, state: "todo", detail: t(`experiments.empty.${id}`) }))} />
          <section className="panel" aria-labelledby="test-pick-title">
            <h2 id="test-pick-title">{t(fixes.length ? "experiments.empty.pick" : "experiments.empty.first")}</h2>
            {fixes.length ? (
              pick(true)
            ) : (
              <Link to={brandPath(brandKey, "check")} className="btn btn-primary btn-big">
                {t("experiments.empty.check")}
              </Link>
            )}
          </section>
          <p className="lede">{t("experiments.why")}</p>
        </>
      )}
    </ModuleShell>
  );
}

function Others({ brandKey, list, entities }: { brandKey: string; list: Experiment[]; entities?: Record<string, string> }) {
  const t = useT();
  const fixTitle = useFixTitle(entities);
  return (
    <Fold title={t("experiments.list.title")}>
      <ul className="rows">
        {list.map((e) => (
          <li key={e.experiment_id}>
            <Link to={experimentsHref(brandKey, e.experiment_id)} className="row">
              <span>{fixTitle(e)}</span>
              <span className="chip">{t(e.state.result ? verdictPill(e.state.result.verdict) : `experiments.phase.${e.state.phase}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
