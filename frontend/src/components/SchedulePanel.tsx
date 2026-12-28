import { useEffect, useId, useRef, useState } from "react";
import { ApiError, getProviderUsage, getSchedule, saveSchedule } from "../api/client";
import type { ProviderInfo, QuestionSet, Schedule, ScheduleRequest } from "../api/types";
import { useAsync } from "../api/useAsync";
import { useFormat, useLang, useT } from "../i18n";
import type { MessageKey } from "../i18n";
import { Details } from "../settings/details";
import { useListFormat, useProviderLabel } from "./dashboard/helpers";
import { questionsPerRun, runCalls } from "./runMath";
import {
  HOURS,
  WEEKDAYS,
  dayAndTime,
  formFrom,
  hourName,
  isPractice,
  lastOutcomeKey,
  lastRanKey,
  schedulable,
  sourceCount,
  weekdayName,
} from "./scheduleModel";
import { toast } from "./Toaster";
import { Collapse } from "./ui/Collapse";

type Form = Omit<ScheduleRequest, "enabled">;

const DEPTHS: { samples: number; label: MessageKey }[] = [
  { samples: 1, label: "dashboard.schedule.depth.one" },
  { samples: 3, label: "dashboard.schedule.depth.three" },
  { samples: 5, label: "dashboard.schedule.depth.five" },
];

function errorKey(err: unknown): MessageKey {
  if (err instanceof ApiError && err.status === 409) return "dashboard.schedule.error.quota";
  if (err instanceof ApiError && err.status === 401) return "dashboard.schedule.error.locked";
  return "dashboard.schedule.error.save";
}

/** Repeating checks (AC-8): one tap turns it on, and every change saves itself. */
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
  const list = useListFormat();
  const { lang } = useLang();
  const locale = `${lang}-IN-u-nu-latn`;
  const labelOf = useProviderLabel(providers);
  const id = useId();
  const usage = useAsync(getProviderUsage, []);
  const [saved, setSaved] = useState<Schedule | null | undefined>(undefined);
  const [form, setForm] = useState<Form>(() => formFrom(null, Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [error, setError] = useState<{ key: MessageKey; tech: string } | null>(null);
  // Only the newest save may change the screen.
  const latest = useRef(0);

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
  const active = saved?.enabled ? saved : null;
  const ready = saved !== undefined && providers !== null && questions !== null;
  const practice = isPractice(form.providers, options);
  const requests = runCalls(questionsPerRun(questions), form.samples, sourceCount(form.providers, options));
  const warning = active ? lastOutcomeKey(active) : null;
  const ran = active ? lastRanKey(active) : null;
  const caps = (usage.status === "ready" ? usage.data : [])
    .filter((u) => u.free_tier?.requests_per_day && options.some((p) => p.provider_id === u.provider_id && p.kind === "live"))
    .map((u) => t("dashboard.schedule.limit", { ai: u.label, n: fmt.number(u.free_tier!.requests_per_day!) }));
  const when = (s: Schedule) => (s.next_run_at ? dayAndTime(s.next_run_at, s.timezone, locale) : "");

  async function save(next: Form, enabled: boolean) {
    const mine = ++latest.current;
    const before = saved;
    setForm(next);
    setError(null);
    try {
      const result = await saveSchedule(brandKey, { ...next, enabled });
      if (mine !== latest.current) return;
      setSaved(result);
      setForm(formFrom(result, result.timezone));
      if (result.enabled) toast(t("dashboard.schedule.saved", { when: when(result) }));
      else if (before?.enabled) {
        toast(t("dashboard.schedule.turnedOff"), { label: t("dashboard.schedule.undo"), run: () => void save(formFrom(before, before.timezone), true) });
      }
    } catch (err) {
      if (mine !== latest.current) return;
      setForm(before ? formFrom(before, before.timezone) : next);
      setError({ key: errorKey(err), tech: err instanceof Error ? err.message : String(err) });
    }
  }

  const change = (patch: Partial<Form>) => void save({ ...form, ...patch }, true);

  const choices: { key: string; label: MessageKey; on: boolean; pick: () => void }[] = [
    {
      key: "off",
      label: "dashboard.schedule.never",
      on: !active,
      // Turning it off keeps the saved choices.
      pick: () => saved && active && void save(formFrom(saved, saved.timezone), false),
    },
    { key: "weekly", label: "dashboard.schedule.weekly", on: active?.cadence === "weekly", pick: () => change({ cadence: "weekly" }) },
    { key: "daily", label: "dashboard.schedule.daily", on: active?.cadence === "daily", pick: () => change({ cadence: "daily" }) },
  ];

  return (
    <section className="card sched" id="schedule" aria-labelledby={`${id}-title`}>
      <div className="switch-row">
        <div>
          <h2 id={`${id}-title`}>{t("dashboard.schedule.title")}</h2>
          <p role="status">
            {saved === undefined
              ? !error && t("dashboard.schedule.loading")
              : active?.next_run_at
                ? t("dashboard.schedule.next", { when: when(active) })
                : t("dashboard.schedule.off")}
          </p>
        </div>
        <div className="pick" role="group" aria-labelledby={`${id}-title`}>
          {choices.map((c) => (
            <button key={c.key} type="button" aria-pressed={c.on} disabled={!ready} onClick={() => !c.on && c.pick()}>
              {t(c.label)}
            </button>
          ))}
        </div>
      </div>

      <Collapse open={!!active}>
        <div className="sched-picks">
          {form.cadence === "weekly" && (
            <label className="field">
              <span className="field-label">{t("dashboard.schedule.day")}</span>
              <select value={form.weekday} onChange={(e) => change({ weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {weekdayName(d, locale)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span className="field-label">{t("dashboard.schedule.time")}</span>
            <select value={form.hour} onChange={(e) => change({ hour: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourName(h, locale)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{t("dashboard.run.which")}</span>
            <select value={form.providers} onChange={(e) => change({ providers: e.target.value })}>
              <option value="auto">
                {isPractice("auto", options) ? t("dashboard.run.whichAutoPractice") : t("dashboard.run.whichAuto", { ais: sourceCount("auto", options) })}
              </option>
              {options.map((p) => (
                <option key={p.provider_id} value={p.provider_id}>
                  {labelOf(p.provider_id)}
                </option>
              ))}
              {/* A saved choice this list can't make: several AIs, or one no longer connected. */}
              {form.providers !== "auto" && !options.some((p) => p.provider_id === form.providers) && (
                <option value={form.providers}>{form.providers.split(",").map((x) => labelOf(x.trim())).join(", ")}</option>
              )}
            </select>
          </label>
          <label className="field">
            <span className="field-label">{t("dashboard.schedule.depth")}</span>
            <select value={form.samples} onChange={(e) => change({ samples: Number(e.target.value) })}>
              {DEPTHS.map((d) => (
                <option key={d.samples} value={d.samples}>
                  {t(d.label)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Collapse>

      {warning && <p className="alert alert-warn">{t(warning)}</p>}
      {error && (
        <div className="alert alert-error" role="alert">
          {t(error.key)}
          <Details>
            <p className="small" lang="en">
              {t("dashboard.run.tech.error", { error: error.tech })}
            </p>
          </Details>
        </div>
      )}

      {ready && (
        <p className="small">
          {ran && <>{t(ran)} </>}
          {practice ? (
            t("dashboard.schedule.practice")
          ) : (
            <>
              {t.n("dashboard.schedule.requests", requests, { n: fmt.number(requests) })}{" "}
              {caps.length > 0 ? t("dashboard.schedule.limits", { limits: list(caps) }) : t("dashboard.schedule.limitsPlain")}
            </>
          )}{" "}
          {t("dashboard.schedule.sleepNote")}
          {active && <> {t("dashboard.schedule.timezone", { zone: form.timezone })}</>}
        </p>
      )}
    </section>
  );
}
