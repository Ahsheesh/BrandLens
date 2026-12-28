// How ready a business is, in six steps: what the Details card on the hub counts. Pure.
import type { AccountStatus, BrandFacts, BrandProfile, QuestionSet, Schedule } from "../../api/types";

export type SetupStep = "profile" | "rivals" | "facts" | "questions" | "accounts" | "schedule";

export interface SetupInput {
  profile: BrandProfile | null;
  questions: QuestionSet | null;
  facts: BrandFacts | null;
  accounts: AccountStatus[] | null;
  schedule: Schedule | null;
}

/** Fewer counted questions than this give a range too wide to be useful (docs/METRICS_v2.md §4). */
const ENOUGH_QUESTIONS = 10;

const hasFacts = (f: BrandFacts | null) => !!f && !!(f.address || f.areas.length || f.hours || f.prices.length || f.services.length);

export function setupSteps({ profile, questions, facts, accounts, schedule }: SetupInput): { step: SetupStep; done: boolean }[] {
  return [
    { step: "profile", done: !!profile?.category && profile.cities.length > 0 },
    { step: "rivals", done: (profile?.competitors.length ?? 0) > 0 },
    { step: "questions", done: (questions?.scored_count ?? 0) >= ENOUGH_QUESTIONS },
    { step: "facts", done: hasFacts(facts) },
    { step: "accounts", done: !!accounts?.some((a) => a.state === "connected") },
    { step: "schedule", done: !!schedule?.enabled },
  ];
}
