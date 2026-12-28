import type { QuestionSet } from "../api/types";

/** Every question a run asks each AI: scored, brand-named, and the ones Truth Check adds. */
export function questionsPerRun(q: QuestionSet | null): number {
  return (q?.scored_count ?? 0) + (q?.unscored_count ?? 0) + (q?.fact_questions?.length ?? 0);
}

/** API calls for one analysis: every question × samples × AIs (a simulated run counts as one source). */
export function runCalls(questions: number, samples: number, ais: number): number {
  return questions * samples * Math.max(1, ais);
}

// Rough time per call. Groq's free tier allows 8,000 tokens a minute and an uncut answer is about 2,000,
// so it is paced to about 4 answers a minute; Qwen on Groq is capped at about one.
const SECONDS_PER_CALL = 3;
const SLOWER: Record<string, number> = { groq: 15, qwen: 60 };

/** About how long one run takes. AIs work side by side, so it is as long as the slowest one. */
export function secondsForRun(questions: number, samples: number, providerIds: string[], practice: boolean): number {
  const each = practice ? SECONDS_PER_CALL : Math.max(SECONDS_PER_CALL, ...providerIds.map((id) => SLOWER[id] ?? 0));
  return questions * samples * each;
}
