// What the front page's story shows, read off the made-up example with the same code the real screens use. No figure on
// the page is typed in.
import { EXAMPLE_AIS, exampleAi } from "../../brand/example";
import { lightLooks, seatsOf } from "../../tree/looks";
import { ILLUSTRATION } from "./illustration";

const { views, answers, names, last } = ILLUSTRATION;

export const LAST = last;
export const BRANCHES = last.model.branches;
export const QUESTIONS = BRANCHES.length;
export const ANSWERS = last.counts.answers;
export const NAMED = last.counts.named;
export const AIS = EXAMPLE_AIS.length;
export const TRIES = Math.round(ANSWERS / QUESTIONS / AIS);
export const RIVALS = [...last.rivals].sort((a, b) => b.named - a.named).slice(0, 4);

/** How full each branch is at each check. */
export const FILLS: number[][] = views.map((v) => v.model.branches.map((s) => s.fill));

/** One light per answer, and what each one says. */
export const SEATS = seatsOf(BRANCHES);
export const LIGHTS = lightLooks(BRANCHES, SEATS);
/** What each answer says: your name, only somebody else's, or nobody's. */
const RANK = { you: 0, rival: 1, nobody: 2 } as const;
const SORTED = BRANCHES.map((b) => b.answers.map((a) => a.kind).sort((a, b2) => RANK[a] - RANK[b2]));
export const KINDS = SEATS.map((s) => SORTED[s.of][s.nth]);
/** The order in which the answers are read out: along every branch at once, from the trunk outwards. */
export const READING = [...SEATS.keys()].sort((a, b) => SEATS[a].nth - SEATS[b].nth || SEATS[a].of - SEATS[b].of);

export interface Shortlist {
  ai: string;
  names: { id: string; name: string; you: boolean }[];
}

/** One answer per branch, as the list of names it gave: the one that says most. */
export const SHORTLISTS: Shortlist[] = BRANCHES.map((branch) => {
  const pick =
    branch.answers.find((a) => (branch.named > 0 ? a.kind === "you" && a.rivals.length > 1 : a.rivals.length > 2)) ??
    branch.answers.find((a) => (branch.named > 0 ? a.kind === "you" : a.rivals.length > 1)) ??
    branch.answers[0];
  const answer = answers.find((o) => o.observation_id === pick.id)!;
  return {
    ai: exampleAi(answer.provider_id),
    names: [...answer.mentions]
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 4)
      .map((m) => ({ id: m.entity_id, name: names[m.entity_id], you: m.entity_kind === "self" })),
  };
});

export const CHECK_SCORES = views.map((v) => ({ score: v.score ?? 0, range: v.range, named: v.counts.named, answers: v.counts.answers }));
