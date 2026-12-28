import type { Cadence, ProviderInfo, Schedule, ScheduleRequest } from "../api/types";
import type { MessageKey } from "../i18n";

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export const HOURS = Array.from({ length: 24 }, (_, h) => h);

const DEFAULTS = { cadence: "weekly" as Cadence, weekday: 0, hour: 9, providers: "auto", samples: 3 };

/** The AIs a schedule may use: the backend refuses Anthropic, whose trial credit is one-time. */
export function schedulable(providers: ProviderInfo[]): ProviderInfo[] {
  return providers.filter((p) => p.configured && p.provider_id !== "anthropic");
}

/** What the form starts from: the saved schedule, or a weekly one in the visitor's time zone. */
export function formFrom(saved: Schedule | null, timezone: string): Omit<ScheduleRequest, "enabled"> {
  if (!saved) return { ...DEFAULTS, timezone };
  const { cadence, weekday, hour, providers, samples } = saved;
  return { cadence, weekday, hour, providers, samples, timezone: saved.timezone };
}

/** How many AIs a choice means: "auto" is every connected real AI, or practice data if there is none. */
export function sourceCount(choice: string, options: ProviderInfo[]): number {
  if (choice !== "auto") return choice.split(",").filter((id) => id.trim()).length;
  return Math.max(1, options.filter((p) => p.kind === "live").length);
}

/** Whether a choice asks only simulated or replayed sources. */
export function isPractice(choice: string, options: ProviderInfo[]): boolean {
  if (choice === "auto") return !options.some((p) => p.kind === "live");
  const ids = choice.split(",").map((id) => id.trim());
  return ids.every((id) => options.find((p) => p.provider_id === id)?.kind === "offline");
}

/** What the owner should know about the last due time; null when there is nothing to report. */
export function lastOutcomeKey(s: Schedule): MessageKey | null {
  switch (s.last_outcome) {
    case "skipped_busy":
      return "dashboard.schedule.last.busy";
    case "skipped_providers":
      return "dashboard.schedule.last.providers";
    case "skipped_quota":
      return "dashboard.schedule.last.quota";
    case "started":
      return s.last_status === "failed" || s.last_status === "cancelled" || s.last_status === "interrupted"
        ? "dashboard.schedule.last.unfinished"
        : null;
    default:
      return null;
  }
}

/** How a scheduled check that did start turned out, when there is nothing to warn about. */
export function lastRanKey(s: Schedule): MessageKey | null {
  if (s.last_outcome !== "started") return null;
  switch (s.last_status) {
    case "completed":
      return "dashboard.schedule.last.done";
    case "partial":
      return "dashboard.schedule.last.partial";
    case "queued":
    case "running":
      return "dashboard.schedule.last.running";
    default:
      return null;
  }
}

/** "Monday 29 December, 9:00 am" in the schedule's own time zone. */
export function dayAndTime(iso: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

/** Monday-first weekday name in a locale, e.g. (0, "en-IN") -> "Monday". */
export function weekdayName(weekday: number, locale: string): string {
  // 1 January 2024 was a Monday.
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + weekday)));
}

/** "9:00 am" for an hour of the day. */
export function hourName(hour: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, 1, hour)),
  );
}
