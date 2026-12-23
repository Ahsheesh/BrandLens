import { useEffect, useId, useState } from "react";
import { ApiError, planExperiment, startExperiment } from "../../api/client";
import type { ExperimentPlan, ExperimentRequest, ExperimentSurface } from "../../api/types";
import { T, useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { MIN_COMPARISON, MIN_TARGETS } from "./experimentModel";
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
 * Plans the test of one suggestion: which questions it should help, how many checks before and
 * after, and the smallest change that would show. The backend works out the plan again after every
 * choice, so what is shown is exactly what gets locked.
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

  const change = (patch: Partial<ExperimentRequest>) => {
    setBusy("plan");
    setChoices((c) => ({ ...c, ...patch }));
  };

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
      <section className="card exp-plan" aria-busy={busy !== null}>
        <p className="eyebrow">{t("experiments.plan.eyebrow")}</p>
        {failed || <p className="status">{t("experiments.plan.loading")}</p>}
        <button type="button" className="link-quiet" onClick={onCancel}>
          {t("experiments.plan.cancel")}
        </button>
      </section>
    );

  // What is ticked now; the plan on screen is still the last valid one when the new choice isn't.
  const targets = new Set(choices.targets ?? plan.targets);
  const baseline = choices.baseline_checks ?? plan.baseline_checks;
  const mde = plan.planned_mde;
  // A mark on nearly every question tells nobody anything.
  const markGap = plan.questions.filter((q) => q.in_gap).length <= plan.questions.length / 2;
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
    <label className="run-field">
      <span className="eyebrow">{t(label)}</span>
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

  return (
    <section className="card exp-plan" aria-labelledby={`${id}-title`}>
      <p className="eyebrow">{t("experiments.plan.eyebrow")}</p>
      <h2 id={`${id}-title`}>{fixTitle(plan)}</h2>
      <p className="exp-lead">{t("experiments.plan.doFixLater", { n: fmt.number(baseline) })}</p>
      {!plan.live && (
        <div className="alert alert-synthetic" role="note">
          {t("experiments.plan.practice")}
        </div>
      )}

      <div className="run-grid exp-choices">
        {pick("experiments.plan.before", baseline, CHECKS, (n) => fmt.number(n), (n) => change({ baseline_checks: n }))}
        {pick("experiments.plan.wait", choices.wait_days ?? plan.wait_days, WAITS, (n) => (n ? days(n) : t("experiments.plan.waitNone")), (n) => change({ wait_days: n }))}
        {pick("experiments.plan.after", choices.followup_checks ?? plan.followup_checks, CHECKS, (n) => fmt.number(n), (n) => change({ followup_checks: n }))}
        {surface === "web" &&
          pick("experiments.plan.every", choices.check_every_days ?? plan.check_every_days, EVERY, days, (n) => change({ check_every_days: n }))}
      </div>
      <p className="muted small">{t("experiments.plan.waitHint")}</p>

      <fieldset className="exp-questions">
        <legend>{t("experiments.plan.questions")}</legend>
        <p className="muted small">{t("experiments.plan.questionsHint", { targets: MIN_TARGETS, comparison: MIN_COMPARISON })}</p>
        <ul>
          {plan.questions.map((q) => (
            <li key={q.key}>
              <label>
                <input type="checkbox" checked={targets.has(q.key)} onChange={() => toggle(q.key)} />
                <span lang="en">{q.text}</span>
                {markGap && q.in_gap && <span className="badge badge-muted">{t("experiments.plan.inGap")}</span>}
              </label>
            </li>
          ))}
        </ul>
        <p className="small" role="status">
          {t("experiments.plan.count", { targets: fmt.number(targets.size), comparison: fmt.number(plan.questions.length - targets.size) })}
        </p>
      </fieldset>

      {failed || (
        <div className="exp-mde" aria-live="polite" aria-busy={busy === "plan"}>
          <p>
            {mde.value === null ? t("experiments.plan.mdeUnknown") : <T k="experiments.plan.mde" vars={{ n: fmt.number(mde.value, 1) }} />}
            {mde.method === "within_check" && <> {t("experiments.plan.mdeOneCheck")}</>}
          </p>
          <p className="muted small">
            {plan.live && <>{t.n("experiments.plan.requests", plan.requests, { n: fmt.number(plan.requests) })} </>}
            {t("experiments.plan.locked")}
          </p>
        </div>
      )}

      <div className="exp-actions">
        <button type="button" className="btn btn-primary" onClick={start} disabled={busy !== null || error !== null}>
          {t(busy === "start" ? "experiments.plan.starting" : busy === "plan" ? "experiments.plan.updating" : "experiments.plan.start")}
        </button>
        <button type="button" className="link-quiet" onClick={onCancel}>
          {t("experiments.plan.cancel")}
        </button>
      </div>
    </section>
  );
}
