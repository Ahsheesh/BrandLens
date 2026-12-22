import { useEffect, useId, useState } from "react";
import { ApiError, getSchedule, saveSchedule } from "../api/client";
import type { Cadence, ProviderInfo, QuestionSet, Schedule } from "../api/types";
import { useFormat, useLang, useT } from "../i18n";
import type { MessageKey } from "../i18n";
import { Details } from "../settings/details";
import { useProviderLabel } from "./dashboard/helpers";
import { runCalls } from "./runMath";
import { HOURS, WEEKDAYS, formFrom, hourName, isPractice, lastOutcomeKey, schedulable, sourceCount, weekdayName } from "./scheduleModel";
import { Collapse } from "./ui/Collapse";
import { DisclosureMark } from "./ui/DisclosureMark";

const CADENCES: { value: Cadence; label: MessageKey }[] = [
  { value: "weekly", label: "dashboard.schedule.weekly" },
  { value: "daily", label: "dashboard.schedule.daily" },
];

const DEPTHS: { samples: number; label: MessageKey }[] = [
  { samples: 1, label: "dashboard.run.depth.quick" },
  { samples: 3, label: "dashboard.run.depth.standard" },
  { samples: 5, label: "dashboard.run.depth.thorough" },
];

function errorKey(err: unknown): MessageKey {
  if (err instanceof ApiError && err.status === 409) return "dashboard.schedule.error.quota";
  if (err instanceof ApiError && err.status === 401) return "dashboard.schedule.error.locked";
  return "dashboard.schedule.error.save";
}

/** Repeating runs (AC-8): one line saying when the next one is, with the choices behind a button. */
export function SchedulePanel({
  brandKey,
  providers,
  questions,
}: {
  brandKey: string;
  providers: ProviderInfo[] | null;
  questions: QuestionSet | null;
}) {
  const t = useT();
  const fmt = useFormat();
  const { lang } = useLang();
  const locale = `${lang}-IN-u-nu-latn`;
  const labelOf = useProviderLabel(providers);
  const formId = useId();
  const [saved, setSaved] = useState<Schedule | null | undefined>(undefined);
  const [form, setForm] = useState(() => formFrom(null, Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ key: MessageKey; tech: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSchedule(brandKey)
      .then((s) => {
        if (cancelled) return;
        setSaved(s);
        if (s) setForm(formFrom(s, s.timezone));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError({ key: "dashboard.schedule.error.load", tech: String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [brandKey]);

  const options = schedulable(providers ?? []);
  const practice = isPractice(form.providers, options);
  const nQuestions = (questions?.scored_count ?? 0) + (questions?.unscored_count ?? 0);
  const requests = runCalls(nQuestions, form.samples, sourceCount(form.providers, options));
  const active = saved?.enabled ? saved : null;
  const warning = active ? lastOutcomeKey(active) : null;
  const ready = saved !== undefined && providers !== null && questions !== null;

  async function save(enabled: boolean) {
    setSaving(true);
    setError(null);
    try {
      // Turning it off keeps the saved choices, not half-made edits.
      const body = !enabled && saved ? formFrom(saved, saved.timezone) : form;
      const next = await saveSchedule(brandKey, { ...body, enabled });
      setSaved(next);
      setForm(formFrom(next, next.timezone));
      setOpen(false);
    } catch (err) {
      setError({ key: errorKey(err), tech: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card dash-run" id="schedule" aria-labelledby={`${formId}-title`}>
      <div className="run-line">
        <div className="run-line-text">
          <h2 id={`${formId}-title`} className="run-title">
            {t("dashboard.schedule.title")}
          </h2>
          <p className="run-time muted" role="status">
            {saved === undefined
              ? !error && t("dashboard.schedule.loading")
              : active?.next_run_at
                ? t(active.cadence === "daily" ? "dashboard.schedule.nextDaily" : "dashboard.schedule.nextWeekly", {
                    when: fmt.dateTime(active.next_run_at, active.timezone),
                  })
                : t("dashboard.schedule.off")}
          </p>
        </div>
        <div className="run-line-actions">
          {active && (
            <button type="button" className="link-quiet" onClick={() => save(false)} disabled={saving}>
              {t("dashboard.schedule.turnOff")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary schedule-toggle"
            aria-expanded={open}
            aria-controls={formId}
            onClick={() => setOpen((v) => !v)}
            disabled={!ready}
          >
            <DisclosureMark open={open} />
            {t(active ? "dashboard.schedule.change" : "dashboard.schedule.setUp")}
          </button>
        </div>
      </div>

      {warning && <p className="alert alert-warn schedule-alert">{t(warning)}</p>}

      <Collapse open={open} id={formId}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(true);
          }}
        >
          <div className="run-grid schedule-grid">
            <div className="run-field">
              <span className="eyebrow" id={`${formId}-cadence`}>
                {t("dashboard.schedule.howOften")}
              </span>
              <div className="segmented schedule-cadence" role="radiogroup" aria-labelledby={`${formId}-cadence`}>
                {CADENCES.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={form.cadence === c.value}
                    className={form.cadence === c.value ? "is-active" : ""}
                    onClick={() => setForm((f) => ({ ...f, cadence: c.value }))}
                  >
                    {t(c.label)}
                  </button>
                ))}
              </div>
            </div>
            {form.cadence === "weekly" && (
              <label className="run-field">
                <span className="eyebrow">{t("dashboard.schedule.day")}</span>
                <select value={form.weekday} onChange={(e) => setForm((f) => ({ ...f, weekday: Number(e.target.value) }))}>
                  {WEEKDAYS.map((d) => (
                    <option key={d} value={d}>
                      {weekdayName(d, locale)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="run-field">
              <span className="eyebrow">{t("dashboard.schedule.time")}</span>
              <select value={form.hour} onChange={(e) => setForm((f) => ({ ...f, hour: Number(e.target.value) }))}>
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourName(h, locale)}
                  </option>
                ))}
              </select>
              <span className="run-models">{t("dashboard.schedule.timezone", { zone: form.timezone })}</span>
            </label>
            <label className="run-field">
              <span className="eyebrow">{t("dashboard.run.which")}</span>
              <select value={form.providers} onChange={(e) => setForm((f) => ({ ...f, providers: e.target.value }))}>
                <option value="auto">
                  {isPractice("auto", options)
                    ? t("dashboard.run.whichAutoPractice")
                    : t("dashboard.run.whichAuto", { ais: sourceCount("auto", options) })}
                </option>
                {options.map((p) => (
                  <option key={p.provider_id} value={p.provider_id}>
                    {labelOf(p.provider_id)}
                  </option>
                ))}
                {/* A saved choice this form can't make: several AIs, or one that is no longer connected. */}
                {form.providers !== "auto" && !options.some((p) => p.provider_id === form.providers) && (
                  <option value={form.providers}>{form.providers.split(",").map((id) => labelOf(id.trim())).join(", ")}</option>
                )}
              </select>
            </label>
            <div className="run-field">
              <span className="eyebrow" id={`${formId}-depth`}>
                {t("dashboard.run.depth")}
              </span>
              <div className="segmented" role="radiogroup" aria-labelledby={`${formId}-depth`}>
                {DEPTHS.map((d) => (
                  <button
                    key={d.samples}
                    type="button"
                    role="radio"
                    aria-checked={form.samples === d.samples}
                    className={form.samples === d.samples ? "is-active" : ""}
                    onClick={() => setForm((f) => ({ ...f, samples: d.samples }))}
                  >
                    {t(d.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="muted small run-note">
            {practice ? t("dashboard.schedule.practice") : t.n("dashboard.schedule.requests", requests, { n: fmt.number(requests) })}{" "}
            {t("dashboard.schedule.sleepNote")}
          </p>
          <div className="run-actions schedule-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t("dashboard.schedule.saving") : t(active ? "dashboard.schedule.save" : "dashboard.schedule.turnOn")}
            </button>
          </div>
        </form>
      </Collapse>

      {error && (
        <div className="alert alert-error schedule-alert" role="alert">
          {t(error.key)}
          <Details>
            <p className="small run-tech" lang="en">
              {t("dashboard.run.tech.error", { error: error.tech })}
            </p>
          </Details>
        </div>
      )}
    </section>
  );
}
