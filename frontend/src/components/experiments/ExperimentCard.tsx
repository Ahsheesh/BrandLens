import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { recordFix, stopExperiment } from "../../api/client";
import type { Experiment, ExperimentResult } from "../../api/types";
import { asQuestion } from "../../brand/describe";
import { useFormat, useT } from "../../i18n";
import type { Formatter } from "../../i18n";
import { Details } from "../../settings/details";
import { brandPath } from "../../shell/paths";
import { useListFormat } from "../dashboard/helpers";
import { brandHref } from "../module/modules";
import { ModuleShell } from "../module/ModuleShell";
import { toast } from "../Toaster";
import { Fold } from "../ui/Fold";
import { ChangePlot } from "./ChangePlot";
import { isActive, resultCase, steps } from "./experimentModel";
import type { Step } from "./experimentModel";
import { TestLine } from "./TestLine";
import { TestWall } from "./TestWall";
import { useFixTitle } from "./useFixTitle";

const points = (fmt: Formatter, x: number) => `${x > 0 ? "+" : ""}${fmt.number(x, 1)}`;

/** One test: the one thing to do now (or what came of it) as the page's title, where it stands, and the fix it is about. */
export function ExperimentCard({
  e,
  brandKey,
  entities,
  labelOf,
  scheduled,
  onChange,
  children,
}: {
  e: Experiment;
  brandKey: string;
  entities?: Record<string, string>;
  labelOf: (id: string) => string;
  /** Whether the brand's checks repeat by themselves; null while unknown. */
  scheduled: boolean | null;
  onChange: (e: Experiment) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const fmt = useFormat();
  const fixTitle = useFixTitle(entities);
  const [stopping, setStopping] = useState(false);
  const [busy, setBusy] = useState(false);
  const targets = useMemo(() => new Set(e.questions.filter((q) => q.target).map((q) => q.key)), [e]);

  const { state } = e;
  const { phase, result } = state;
  const active = isActive(e);
  const checking = phase === "baseline" || phase === "followup";
  const early = phase === "baseline" && state.baseline_ids.length > 0;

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
  else if (phase === "ready") say = t("experiments.say.yourTurn");
  else if (phase === "waiting") say = t("experiments.say.waiting", { date: fmt.date(state.wait_until!) });
  else say = t("experiments.say.followup", { ...counted(state.followup_ids, e.followup_checks), date: fmt.date(state.deadline!) });

  const detail = (s: Step): string => {
    if (s.id === "before") return t("experiments.step.checks", counted(state.baseline_ids, e.baseline_checks));
    if (s.id === "after") return t("experiments.step.checks", counted(state.followup_ids, e.followup_checks));
    if (s.id === "fix") return state.done_at ? fmt.date(state.done_at) : t("experiments.step.you");
    if (s.id === "wait") return state.wait_until ? t("experiments.step.until", { date: fmt.date(state.wait_until) }) : t.n("experiments.plan.waitDays", e.wait_days, { n: fmt.number(e.wait_days) });
    return result ? fmt.date(result.decided_at) : "";
  };

  return (
    <ModuleShell
      section="fixes"
      title={say}
      blurb={fixTitle(e)}
      wall={<TestWall questions={e.questions} targets={targets} />}
      actions={
        <>
          {!e.live && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
          <span className="small">{t("experiments.startedOn", { date: fmt.date(e.locked_at) })}</span>
          {e.surface === "web" && <span className="small">{t("experiments.surface.web")}</span>}
        </>
      }
    >
      <TestLine steps={steps(e).map((s) => ({ ...s, detail: detail(s) }))} />

      {active && e.questions_missing > 0 && (
        <p className="alert alert-warn" role="note">
          {t.n("experiments.need.missing", e.questions_missing, { n: fmt.number(e.questions_missing) })} <Link to={`${brandHref(brandKey, "details")}#questions`}>{t("experiments.need.missingCta")}</Link>
        </p>
      )}
      {result && (
        <section className="panel">
          <ResultNotes e={e} r={result} labelOf={labelOf} />
          <ChangePlot r={result} />
        </section>
      )}

      {(phase === "ready" || checking) && (
        <div className="panel">
          <div className="check-buttons">
            {phase === "ready" && (
              <button type="button" className="btn btn-primary btn-big" disabled={busy} onClick={act(recordFix)}>
                {t("experiments.act.fixed")}
              </button>
            )}
            {checking && e.surface === "answers" && (
              <Link to={brandPath(brandKey, "check")} className="btn btn-primary btn-big">
                {t("experiments.act.check")}
              </Link>
            )}
            {early && (
              <button type="button" className="btn btn-secondary btn-big" disabled={busy} onClick={act(recordFix)}>
                {t("experiments.act.fixedEarly")}
              </button>
            )}
          </div>
          {early && <p>{t("experiments.act.fixedEarlyNote")}</p>}
          {checking && e.surface === "web" && <p>{t.n("experiments.need.web", e.check_every_days, { n: fmt.number(e.check_every_days) })}</p>}
          {checking && e.surface === "answers" && (
            <p>
              {t("experiments.need.sameSetup", { n: fmt.number(e.samples) })} {scheduled === false && <Link to={`${brandHref(brandKey, "analysis")}#schedule`}>{t("experiments.need.scheduleCta")}</Link>}
            </p>
          )}
        </div>
      )}

      <div>
        <Fold title={t("experiments.questions.show")} count={fmt.number(e.questions.length)}>
          <p>{t("experiments.why")}</p>
          <div className="test-sides">
            {([true, false] as const).map((target) => (
              <div key={String(target)}>
                <h3>{t(target ? "experiments.questions.targets" : "experiments.questions.comparison")}</h3>
                <ul className="lines">
                  {e.questions
                    .filter((q) => q.target === target)
                    .map((q) => (
                      <li key={q.key}>{asQuestion(q.text)}</li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </Fold>
        {children}
      </div>

      <Details block>
        <p className="small muted">
          {e.experiment_id} · {e.providers.map(labelOf).join(", ")}
          {e.planned_mde.value !== null && <> · {t("experiments.planned", { n: fmt.number(e.planned_mde.value, 1) })}</>}
          {result?.difference != null && result.difference_ci95 && (
            <> · {t("experiments.result.difference", { delta: points(fmt, result.difference), lo: points(fmt, result.difference_ci95[0]), hi: points(fmt, result.difference_ci95[1]) })}</>
          )}
        </p>
      </Details>

      {active &&
        (stopping ? (
          <div className="alert test-stop" role="group" aria-label={t("experiments.act.stopSure")}>
            <span>{t("experiments.act.stopSure")}</span>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={act(stopExperiment)}>
              {t("experiments.act.stopYes")}
            </button>
            <button type="button" className="btn btn-secondary" autoFocus onClick={() => setStopping(false)}>
              {t("experiments.act.stopNo")}
            </button>
          </div>
        ) : (
          <p>
            <button type="button" className="link-quiet" onClick={() => setStopping(true)}>
              {t("experiments.act.stop")}
            </button>
          </p>
        ))}
    </ModuleShell>
  );
}

/** What has to be read along with a result: what was left out, and why a rise is not proof. */
function ResultNotes({ e, r, labelOf }: { e: Experiment; r: ExperimentResult; labelOf: (id: string) => string }) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const fewer = e.state.followup_ids.length < e.followup_checks;
  const dropped = r.dropped_providers.length > 0 && r.reason !== "model_changed";
  if (!fewer && !dropped && r.verdict !== "rose_after") return null;
  return (
    <p>
      {r.verdict === "rose_after" && <>{t("experiments.result.notProof")} </>}
      {fewer && <>{t("experiments.result.fewer", { done: fmt.number(e.state.followup_ids.length), total: fmt.number(e.followup_checks) })} </>}
      {dropped && t("experiments.result.dropped", { ais: list(r.dropped_providers.map(labelOf)) })}
    </p>
  );
}
