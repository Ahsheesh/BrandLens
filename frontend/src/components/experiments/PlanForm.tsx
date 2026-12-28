import { ArrowRightLeft } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ApiError, planExperiment, startExperiment } from "../../api/client";
import type { ExperimentPlan, ExperimentRequest, ExperimentSurface } from "../../api/types";
import { asQuestion } from "../../brand/describe";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { useReducedMotion } from "../../settings/motion";
import { PageLoading } from "../../pages/PageState";
import { ModuleShell } from "../module/ModuleShell";
import { MIN_COMPARISON, MIN_TARGETS } from "./experimentModel";
import type { StepId } from "./experimentModel";
import { TestLine } from "./TestLine";
import { TestWall } from "./TestWall";
import { useFixTitle } from "./useFixTitle";

const CHECKS = [2, 3, 4, 5, 6];
const WAITS = [0, 7, 14, 21, 28];
const EVERY = [1, 3, 7, 14];

const ERROR_CODES = [
  "unknown_recommendation", "no_complete_check", "too_few_questions", "unknown_question",
  "too_few_targets", "too_few_comparison", "already_testing", "already_done",
] as const;

function errorKey(err: unknown): MessageKey {
  const code = ERROR_CODES.find((c) => err instanceof ApiError && err.code === c);
  return code ? `experiments.error.${code}` : "experiments.plan.failed";
}

/**
 * Plans the test of one fix: the timeline is the form, and each question goes on one of two sides.
 * The backend works out the plan again after every choice, so what is shown is exactly what gets locked.
 */
export function PlanForm({
  brandKey,
  surface,
  recommendationId,
  entities,
  onStarted,
  onCancel,
}: {
  brandKey: string;
  surface: ExperimentSurface;
  recommendationId: string;
  entities?: Record<string, string>;
  onStarted: (experimentId: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const id = useId();
  const still = useReducedMotion();
  const fixTitle = useFixTitle(entities);
  const [choices, setChoices] = useState<ExperimentRequest>({ surface, recommendation_id: recommendationId });
  const [plan, setPlan] = useState<ExperimentPlan | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<"plan" | "start" | null>("plan");

  useEffect(() => {
    let cancelled = false;
    planExperiment(brandKey, choices)
      .then((p) => {
        if (cancelled) return;
        setPlan(p);
        setError(null);
        setBusy(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err);
        setBusy(null);
      });
    return () => {
      cancelled = true;
    };
  }, [brandKey, choices]);

  // What is chosen now; the plan on screen is still the last valid one when the new choice isn't.
  const targets = useMemo(() => new Set(choices.targets ?? plan?.targets), [choices.targets, plan]);

  const change = (patch: Partial<ExperimentRequest>) => {
    setBusy("plan");
    setChoices((c) => ({ ...c, ...patch }));
  };

  const cancel = (
    <button type="button" className="btn btn-ghost btn-big" onClick={onCancel}>
      {t("experiments.plan.cancel")}
    </button>
  );
  const failed = error !== null && (
    <div className="alert alert-warn" role="alert">
      {t(errorKey(error))}
      <Details>
        {" "}
        <span className="small" lang="en">
          {error instanceof Error ? error.message : String(error)}
        </span>
      </Details>
    </div>
  );
  if (!plan)
    return (
      <ModuleShell section="fixes" title={t("experiments.title")} blurb={t("experiments.blurb")}>
        {failed || <PageLoading words={t("experiments.plan.loading")} />}
        <div className="check-buttons">{cancel}</div>
      </ModuleShell>
    );

  const baseline = choices.baseline_checks ?? plan.baseline_checks;
  const mde = plan.planned_mde;
  const toggle = (key: string) => {
    const next = new Set(targets);
    if (!next.delete(key)) next.add(key);
    change({ targets: [...next] });
  };

  function start() {
    setBusy("start");
    startExperiment(brandKey, choices)
      .then((e) => onStarted(e.experiment_id))
      .catch((err: unknown) => {
        setError(err);
        setBusy(null);
      });
  }

  const pick = (label: MessageKey, value: number, options: number[], text: (n: number) => string, set: (n: number) => void) => (
    <label>
      <span className="sr-only">{t(label)}</span>
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        {options.map((n) => (
          <option key={n} value={n}>
            {text(n)}
          </option>
        ))}
      </select>
    </label>
  );
  const days = (n: number) => t.n("experiments.plan.waitDays", n, { n: fmt.number(n) });
  const looks = (n: number) => t("experiments.plan.looks", { n: fmt.number(n) });
  const step = (id: StepId, detail: ReactNode) => ({ id, detail, state: "todo" as const });

  return (
    <ModuleShell
      section="fixes"
      title={t("experiments.plan.notYet")}
      blurb={fixTitle(plan)}
      wall={<TestWall questions={plan.questions} targets={targets} />}
      actions={!plan.live && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
    >
      <section className="panel" aria-label={t("experiments.plan.new")}>
        <TestLine
          steps={[
            step("before", pick("experiments.plan.before", baseline, CHECKS, looks, (n) => change({ baseline_checks: n }))),
            step("fix", t("experiments.step.you")),
            step("wait", pick("experiments.plan.wait", choices.wait_days ?? plan.wait_days, WAITS, (n) => (n ? days(n) : t("experiments.plan.waitNone")), (n) => change({ wait_days: n }))),
            step("after", pick("experiments.plan.after", choices.followup_checks ?? plan.followup_checks, CHECKS, looks, (n) => change({ followup_checks: n }))),
            step("result", ""),
          ]}
        />
        <p>{t("experiments.plan.waitHint")}</p>
        {surface === "web" && (
          <p>
            {t("experiments.plan.every")} {pick("experiments.plan.every", choices.check_every_days ?? plan.check_every_days, EVERY, days, (n) => change({ check_every_days: n }))}
          </p>
        )}
      </section>

      <section className="panel" aria-labelledby={`${id}-why`}>
        <h2 id={`${id}-why`}>{t("experiments.why")}</h2>
        <div className="test-sides">
          {([true, false] as const).map((target) => {
            const side = plan.questions.filter((q) => targets.has(q.key) === target);
            return (
              <div key={String(target)}>
                <h3>
                  {t(target ? "experiments.questions.targets" : "experiments.questions.comparison")} <span className="num">{fmt.number(side.length)}</span>
                </h3>
                <p className="small">{t("experiments.plan.atLeast", { n: fmt.number(target ? MIN_TARGETS : MIN_COMPARISON) })}</p>
                <ul className="rows">
                  {side.map((q) => (
                    <motion.li key={q.key} layout={!still} layoutId={still ? undefined : `${id}-${q.key}`}>
                      <button type="button" className={`row${target ? "" : " is-watched"}`} onClick={() => toggle(q.key)} aria-label={t(target ? "experiments.plan.toWatch" : "experiments.plan.toFix", { question: asQuestion(q.text) })}>
                        <span>{asQuestion(q.text)}</span>
                        <ArrowRightLeft size={16} aria-hidden="true" />
                      </button>
                    </motion.li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        {failed || (
          <div className="test-size" aria-live="polite" aria-busy={busy === "plan"}>
            <p>
              <b>{mde.value === null ? t("experiments.plan.mdeUnknown") : t("experiments.plan.smallest", { n: fmt.number(mde.value, 1) })}</b>
            </p>
            <p>
              {mde.method === "within_check" && <>{t("experiments.plan.mdeOneCheck")} </>}
              {plan.live && <>{t.n("experiments.plan.requests", plan.requests, { n: fmt.number(plan.requests) })} </>}
              {t("experiments.plan.locked")}
            </p>
          </div>
        )}
        <div className="check-buttons">
          <button type="button" className="btn btn-primary btn-big" onClick={start} disabled={busy !== null || error !== null}>
            {t(busy === "start" ? "experiments.plan.starting" : busy === "plan" ? "experiments.plan.updating" : "experiments.plan.start")}
          </button>
          {cancel}
        </div>
      </section>
    </ModuleShell>
  );
}
