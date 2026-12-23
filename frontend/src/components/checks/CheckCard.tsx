import type { ReactNode } from "react";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import type { CheckJob } from "./useCheckJob";

/** The card that starts a check: its form (`children`) while idle, its progress while running. */
export function CheckCard({ check, runningText, titleId, children }: { check: CheckJob; runningText: string; titleId: string; children: ReactNode }) {
  const t = useT();
  const fmt = useFormat();
  const { job, running, busy, error } = check;
  const fraction = job && job.total > 0 ? Math.min(1, job.done / job.total) : 0;

  return (
    <section className="card dash-run source-run" aria-labelledby={titleId}>
      {running && job ? (
        <>
          <p className="run-live-line">
            <strong id={titleId}>{runningText}</strong>
            {job.total > 0 && <span className="run-live-count">{t("common.check.progress", { done: fmt.number(job.done), total: fmt.number(job.total) })}</span>}
          </p>
          <div className="progress" role="progressbar" aria-label={runningText} aria-valuenow={Math.round(fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="progress-bar" style={{ transform: `scaleX(${fraction})` }} />
          </div>
          <p className="source-run-foot">
            <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={check.cancel}>
              {t("common.check.cancel")}
            </button>
            <span className="muted small">{t("common.check.cancelNote")}</span>
          </p>
        </>
      ) : (
        children
      )}
      {job && (job.status === "failed" || job.status === "interrupted") && (
        <div className="alert alert-error" role="alert">
          {t("common.check.failed")}
          {job.error && <Technical text={job.error} />}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {t(error.key, { reason: error.tech })}
          {error.key !== "common.check.error.refused" && <Technical text={error.tech} />}
        </div>
      )}
    </section>
  );
}

function Technical({ text }: { text: string }) {
  return (
    <Details>
      {" "}
      <span className="small" lang="en">
        {text}
      </span>
    </Details>
  );
}

/** Which service answers and how often each question is asked. */
export function ServicePicker({
  services,
  value,
  onChange,
  samples,
  onSamples,
  labels,
}: {
  services: { provider_id: string; label: string; configured: boolean; live: boolean }[];
  value: string;
  onChange(id: string): void;
  samples: number;
  onSamples(n: number): void;
  labels: { service: string; practice: string; needsKey(service: string): string; samples: string };
}) {
  const fmt = useFormat();
  return (
    <>
      <label className="run-field">
        <span className="eyebrow">{labels.service}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {services.map((s) => (
            <option key={s.provider_id} value={s.provider_id} disabled={!s.configured}>
              {!s.live ? labels.practice : s.configured ? s.label : labels.needsKey(s.label)}
            </option>
          ))}
        </select>
      </label>
      <div className="run-field">
        <span className="eyebrow" aria-hidden="true">
          {labels.samples}
        </span>
        <div className="segmented" role="radiogroup" aria-label={labels.samples}>
          {[1, 2, 3].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={samples === n} className={samples === n ? "is-active" : ""} onClick={() => onSamples(n)}>
              {fmt.number(n)}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The list of a brand's stored checks, when there is more than one. */
export function CheckChooser({ label, value, checks, onChange }: { label: string; value: string; checks: { check_id: string; created_at: string; name: string }[]; onChange(id: string): void }) {
  const fmt = useFormat();
  if (checks.length < 2) return null;
  return (
    <label className="source-checks">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {checks.map((c) => (
          <option key={c.check_id} value={c.check_id}>
            {fmt.date(c.created_at)} · {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
