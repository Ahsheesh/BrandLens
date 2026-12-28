import { describe, expect, it } from "vitest";
import type { ProviderInfo, Schedule } from "../api/types";
import { formFrom, hourName, isPractice, lastOutcomeKey, schedulable, sourceCount, weekdayName, dayAndTime, lastRanKey } from "./scheduleModel";

const ai = (provider_id: string, kind: "live" | "offline", configured = true): ProviderInfo => ({
  provider_id,
  label: provider_id,
  configured,
  model: null,
  kind,
});

const saved: Schedule = {
  brand_key: "b",
  enabled: false,
  cadence: "daily",
  weekday: 3,
  hour: 18,
  timezone: "Asia/Kolkata",
  providers: "groq",
  samples: 1,
  resolved_providers: ["groq"],
  live: true,
  requests_per_run: 17,
  next_run_at: null,
  last_due_at: null,
  last_outcome: null,
  last_job_id: null,
  last_status: null,
};

describe("schedule choices", () => {
  const options = schedulable([ai("groq", "live"), ai("gemini", "live"), ai("anthropic", "live"), ai("openai", "live", false), ai("synthetic", "offline")]);

  it("leaves out Anthropic and AIs that are not connected", () => {
    expect(options.map((p) => p.provider_id)).toEqual(["groq", "gemini", "synthetic"]);
  });

  it("counts the AIs a choice asks", () => {
    expect(sourceCount("auto", options)).toBe(2);
    expect(sourceCount("groq", options)).toBe(1);
    expect(sourceCount("groq,gemini", options)).toBe(2);
    expect(sourceCount("auto", [ai("synthetic", "offline")])).toBe(1);
  });

  it("knows practice data from real AIs", () => {
    expect(isPractice("auto", options)).toBe(false);
    expect(isPractice("synthetic", options)).toBe(true);
    expect(isPractice("auto", [ai("synthetic", "offline")])).toBe(true);
  });

  it("starts weekly in the visitor's time zone, or from what was saved", () => {
    expect(formFrom(null, "Europe/London")).toMatchObject({ cadence: "weekly", timezone: "Europe/London" });
    expect(formFrom(saved, "Europe/London")).toEqual({
      cadence: "daily", weekday: 3, hour: 18, providers: "groq", samples: 1, timezone: "Asia/Kolkata",
    });
  });
});

describe("schedule wording", () => {
  it("numbers weekdays from Monday, as the backend does", () => {
    expect(weekdayName(0, "en-IN")).toBe("Monday");
    expect(weekdayName(6, "en-IN")).toBe("Sunday");
  });

  it("names hours without shifting them to the local time zone", () => {
    expect(hourName(0, "en-GB")).toBe("0:00");
    expect(hourName(18, "en-US")).toMatch(/^6:00\sPM$/);
  });

  it("reports a skipped or unfinished run, and stays quiet about a good one", () => {
    expect(lastOutcomeKey(saved)).toBeNull();
    expect(lastOutcomeKey({ ...saved, last_outcome: "skipped_quota" })).toBe("dashboard.schedule.last.quota");
    expect(lastOutcomeKey({ ...saved, last_outcome: "started", last_status: "completed" })).toBeNull();
    expect(lastOutcomeKey({ ...saved, last_outcome: "started", last_status: "failed" })).toBe("dashboard.schedule.last.unfinished");
  });
});

describe("lastRanKey", () => {
  const ran = (last_status: string) => lastRanKey({ last_outcome: "started", last_status } as Parameters<typeof lastRanKey>[0]);

  it("says how a check that started turned out", () => {
    expect(ran("completed")).toBe("dashboard.schedule.last.done");
    expect(ran("partial")).toBe("dashboard.schedule.last.partial");
    expect(ran("running")).toBe("dashboard.schedule.last.running");
    expect(ran("failed")).toBeNull();
  });
});

describe("dayAndTime", () => {
  it("reads in the schedule's time zone", () => {
    expect(dayAndTime("2026-12-28T03:30:00Z", "Asia/Kolkata", "en-IN")).toMatch(/Monday.*28 December.*9:00/);
  });
});
