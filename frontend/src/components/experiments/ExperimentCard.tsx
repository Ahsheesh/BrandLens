import { useId, useState } from "react";
import { recordFix, stopExperiment } from "../../api/client";
import type { Experiment, ExperimentResult } from "../../api/types";
import { T, useFormat, useT } from "../../i18n";
import type { Formatter } from "../../i18n";
import { useListFormat } from "../dashboard/helpers";
import { verdictTone } from "../dashboard/visibility";
import { brandHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { toast } from "../Toaster";
import { Collapse } from "../ui/Collapse";
import { DisclosureMark } from "../ui/DisclosureMark";
import { isActive, resultCase, steps, verdictPill } from "./experimentModel";
import type { Step } from "./experimentModel";
import { useFixTitle } from "./useFixTitle";

const points = (fmt: Formatter, x: number) => `${x > 0 ? "+" : ""}${fmt.number(x, 1)}`;

/** One experiment: where it stands, the one thing its owner has to do, and at the end its result. */
export function ExperimentCard({
  e,
  brandKey,
  entities,
  labelOf,
  scheduled,
  highlight,
  onChange,
}: {
  e: Experiment;
  brandKey: string;
  entities?: Record<string, string>;
  labelOf: (id: string) => string;
  /** Whether the brand's checks repeat by themselves; null while unknown. */
  scheduled: boolean | null;
  highlight: boolean;
  onChange: (e: Experiment) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const id = useId();
  const fixTitle = useFixTitle(entities);
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [busy, setBusy] = useState(false);

  const { state } = e;
  const { phase, result } = state;
  const active = isActive(e);
  const checking = phase === "baseline" || phase === "followup";
  const title = fixTitle(e);

  const act = (call: (brandKey: string, id: string) => Promise<Experiment>) => () => {
    setBusy(true);
    call(brandKey, e.experiment_id)
      .then(onChange)
      .catch(() => toast(t("experiments.act.failed")))
      .finally(() => {
        setBusy(false);
        setStopping(false);
      });
  };

  const counted = (ids: string[], total: number) => ({ done: fmt.number(ids.length), total: fmt.number(total) });
  let say: string;
  if (phase === "stopped") say = t(`experiments.say.stopped.${state.reason ?? "owner"}`);
  else if (phase === "decided") say = t(`experiments.result.${resultCase(result!)}`);
  else if (phase === "baseline") say = t("experiments.say.baseline", counted(state.baseline_ids, e.baseline_checks));
  else if (phase === "ready") say = t("experiments.say.ready", { total: fmt.number(e.baseline_checks) });
  else if (phase === "waiting") say = t("experiments.say.waiting", { date: fmt.date(state.wait_until!) });
  else say = t("experiments.say.followup", { ...counted(state.followup_ids, e.followup_checks), date: fmt.date(state.deadline!) });

  return (
    <li className={`card exp-card${highlight ? " is-highlighted" : ""}`} id={e.experiment_id} aria-labelledby={`${id}-title`}>
      <div className="impact-row-top">
        <h3 id={`${id}-title`}>{title}</h3>
        <span className="status-pill" data-tone={result ? verdictTone(result.verdict) : phase === "ready" ? "warn" : "muted"}>
          <T k={result ? verdictPill(result.verdict) : `experiments.phase.${phase}`} />
        </span>
      </div>
      <p className="exp-meta muted small">
        {!e.live && <span className="badge badge-synthetic">{t("pages.origin.synthetic")}</span>}
        <span>{t(`experiments.surface.${e.surface}`)}</span>
        <span>{t("experiments.startedOn", { date: fmt.date(e.locked_at) })}</span>
        {state.done_at && <span>{t("experiments.fixedOn", { date: fmt.date(state.done_at) })}</span>}
        {result && <span>{t("experiments.decidedOn", { date: fmt.date(result.decided_at) })}</span>}
      </p>

      <ol className="exp-steps">
        {steps(e).map((s) => (
          <StepItem key={s.id} step={s} count={stepCount(e, s, fmt)} />
        ))}
      </ol>

      <p className="exp-lead">{say}</p>
      {result && <ResultNumbers e={e} r={result} labelOf={labelOf} />}

      {active && e.questions_missing > 0 && (
        <div className="alert alert-warn" role="note">
          {t.n("experiments.need.missing", e.questions_missing, { n: fmt.number(e.questions_missing) })}{" "}
          <TransitionLink to={`${brandHref(brandKey, "details")}#questions`}>{t("experiments.need.missingCta")}</TransitionLink>
        </div>
      )}
      {checking && e.surface === "web" && <p className="muted small">{t.n("experiments.need.web", e.check_every_days, { n: fmt.number(e.check_every_days) })}</p>}
      {checking && e.surface === "answers" && (
        <p className="muted small">
          {scheduled === false && (
            <>
              {t("experiments.need.schedule")}{" "}
              <TransitionLink to={`${brandHref(brandKey, "analysis")}#schedule`}>{t("experiments.need.scheduleCta")}</TransitionLink>.{" "}
            </>
          )}
          {t("experiments.need.sameSetup", { n: fmt.number(e.samples) })}
        </p>
      )}

      <div className="exp-actions">
        {phase === "ready" && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={act(recordFix)}>
            {t("experiments.act.fixed")}
          </button>
        )}
        {phase === "baseline" && state.baseline_ids.length > 0 && (
          <button type="button" className="link-quiet" disabled={busy} onClick={act(recordFix)} title={t("experiments.act.fixedEarlyNote")}>
            {t("experiments.act.fixedEarly")}
          </button>
        )}
        <button type="button" className="link-quiet" aria-expanded={open} aria-controls={`${id}-q`} onClick={() => setOpen((o) => !o)}>
          <DisclosureMark open={open} />
          {t(open ? "experiments.questions.hide" : "experiments.questions.show")}
        </button>
        {active &&
          (stopping ? (
            <span className="exp-stop" role="group" aria-label={t("experiments.act.stopSure")}>
              {t("experiments.act.stopSure")}
              <button type="button" className="link-quiet" disabled={busy} onClick={act(stopExperiment)}>
                {t("experiments.act.stopYes")}
              </button>
              <button type="button" className="link-quiet" onClick={() => setStopping(false)}>
                {t("experiments.act.stopNo")}
              </button>
            </span>
          ) : (
            <button type="button" className="link-quiet" onClick={() => setStopping(true)}>
              {t("experiments.act.stop")}
            </button>
          ))}
      </div>

      <Collapse open={open} id={`${id}-q`}>
        <div className="exp-sides">
          {([true, false] as const).map((target) => (
            <div key={String(target)}>
              <p className="eyebrow">{t(target ? "experiments.questions.targets" : "experiments.questions.comparison")}</p>
              <ul className="small" lang="en">
                {e.questions.filter((q) => q.target === target).map((q) => (
                  <li key={q.key}>{q.text}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Collapse>
    </li>
  );
}

function stepCount(e: Experiment, s: Step, fmt: Formatter): string {
  if (s.id === "before") return `${fmt.number(e.state.baseline_ids.length)}/${fmt.number(e.baseline_checks)}`;
  if (s.id === "after") return `${fmt.number(e.state.followup_ids.length)}/${fmt.number(e.followup_checks)}`;
  return "";
}

function StepItem({ step, count }: { step: Step; count: string }) {
  const t = useT();
  return (
    <li className={`is-${step.state}`} aria-current={step.state === "current" ? "step" : undefined}>
      <span className="exp-step-dot" aria-hidden="true" />
      <span>
        {t(`experiments.step.${step.id}`)} {count && <span className="muted">{count}</span>}
        {step.state !== "todo" && <span className="sr-only"> {t(`experiments.step.${step.state}`)}</span>}
      </span>
    </li>
  );
}

/** Every number with its likely range; the reasons a rise may not be about the fix come with it. */
function ResultNumbers({ e, r, labelOf }: { e: Experiment; r: ExperimentResult; labelOf: (id: string) => string }) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const range = (ci: [number, number]) => ({ lo: points(fmt, ci[0]), hi: points(fmt, ci[1]) });
  const p = r.primary;
  const c = r.comparison;
  return (
    <div className="exp-result">
      {p?.delta != null && p.ci95 && p.ci95[0] < p.ci95[1] && (
        <p>
          <T
            k="experiments.result.change"
            vars={{ before: fmt.number(p.vi_before ?? 0, 1), after: fmt.number(p.vi_after ?? 0, 1), delta: points(fmt, p.delta), ...range(p.ci95) }}
          />
        </p>
      )}
      {c?.delta != null && c.ci95 && (
        <p>
          {/* No question moved at all: a range of 0 to 0 would claim a certainty nobody has. */}
          {c.verdict === "not_named" || c.ci95[0] === c.ci95[1]
            ? t.n("experiments.result.othersFlat", c.questions, { n: fmt.number(c.questions) })
            : t("experiments.result.others", { delta: points(fmt, c.delta), ...range(c.ci95) })}
        </p>
      )}
      {r.difference != null && r.difference_ci95 && <p>{t("experiments.result.difference", { delta: points(fmt, r.difference), ...range(r.difference_ci95) })}</p>}
      <p className="muted small">
        {p?.mde != null && <>{t("experiments.result.mde", { n: fmt.number(p.mde, 1) })} </>}
        {e.state.followup_ids.length < e.followup_checks && (
          <>{t("experiments.result.fewer", { done: fmt.number(e.state.followup_ids.length), total: fmt.number(e.followup_checks) })} </>
        )}
        {r.dropped_providers.length > 0 && r.reason !== "model_changed" && <>{t("experiments.result.dropped", { ais: list(r.dropped_providers.map(labelOf)) })} </>}
        {r.verdict === "rose_after" && t("experiments.result.notProof")}
      </p>
    </div>
  );
}
