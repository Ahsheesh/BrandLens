import type { QuestionSet } from "../api/types";

/** Every question a run asks each AI: scored, brand-named, and the ones Truth Check adds. */
export function questionsPerRun(q: QuestionSet | null): number {
  return (q?.scored_count ?? 0) + (q?.unscored_count ?? 0) + (q?.fact_questions?.length ?? 0);
}

/** API calls for one analysis: every question × samples × AIs (a simulated run counts as one source). */
export function runCalls(questions: number, samples: number, ais: number): number {
  return questions * samples * Math.max(1, ais);
}
