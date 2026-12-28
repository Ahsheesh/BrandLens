import type { Citation, EntityKind, SourceAnswer, SourcePage, WrongFact } from "../../api/types";

// Pure logic behind the Source Map page and the answer replay.

/** "https://www.guide.example/x" -> "guide.example". The input itself when it isn't an address. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Only real web addresses become links: practice pages live on `.example`, which never exists. */
export function isLinkable(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.hostname.endsWith(".example");
  } catch {
    return false;
  }
}

/** The pages one answer cites, numbered 1, 2, 3 in the order they first appear. */
export function citedPages(citations: Citation[]): { number: number; page_id: string; url: string; title: string }[] {
  const seen = new Map<string, Citation>();
  const at = (c: Citation) => c.end ?? Number.POSITIVE_INFINITY;
  for (const c of [...citations].sort((x, y) => (at(x) === at(y) ? 0 : at(x) - at(y)))) if (!seen.has(c.page_id)) seen.set(c.page_id, c);
  return [...seen.values()].map((c, i) => ({ number: i + 1, page_id: c.page_id, url: c.url, title: c.title }));
}

export type Piece =
  | { type: "text"; text: string; mention?: EntityKind; wrong?: WrongFact }
  | { type: "cite"; number: number; page_id: string };

// Citation marks as the services write them into the text: 【1†L3-L9】 always, and [1] or a
// ([site](https://…)) link only where the service says a page is cited.
const BRACKET_MARK = /\s?【[^】]*】/g;
const NUMBER_MARK = /\s?\[\d+\]/g;
const LINK_MARK = /\s?\(?\[[^\]]*\]\(https?:[^)\s]*\)\)?/g;

function hiddenSpans(text: string, citations: Citation[]): [number, number][] {
  const inCitation = (s: number, e: number) => citations.some((c) => c.start !== null && c.end !== null && s < c.end && e > c.start);
  const spans = (re: RegExp) => [...text.matchAll(re)].map((m): [number, number] => [m.index, m.index + m[0].length]);
  return [...spans(BRACKET_MARK), ...[...spans(NUMBER_MARK), ...spans(LINK_MARK)].filter(([s, e]) => inCitation(s, e))];
}

/**
 * One answer cut into pieces the way a customer reads it: citation marks and bold markers gone,
 * names and wrong statements marked, a numbered chip where each page is cited.
 */
export function replayPieces(answer: Pick<SourceAnswer, "response_text" | "mentions" | "citations" | "wrong_facts">): Piece[] {
  const text = answer.response_text;
  const within = (at: number) => Math.max(0, Math.min(text.length, at));
  const mentions = answer.mentions.filter((m) => m.char_end > m.char_start);
  const hidden = hiddenSpans(text, answer.citations);
  const numbers = new Map(citedPages(answer.citations).map((p) => [p.page_id, p.number]));

  const chips = new Map<number, Set<string>>();
  for (const c of answer.citations) {
    if (c.end === null) continue;
    let at = within(c.end);
    // Never split a highlighted name.
    for (const m of mentions) if (m.char_start < at && at < m.char_end) at = m.char_end;
    chips.set(at, (chips.get(at) ?? new Set()).add(c.page_id));
  }

  const cuts = new Set([0, text.length, ...chips.keys()]);
  for (const [s, e] of hidden) cuts.add(s).add(e);
  for (const m of mentions) cuts.add(within(m.char_start)).add(within(m.char_end));
  for (const w of answer.wrong_facts) cuts.add(within(w.start)).add(within(w.end));
  const points = [...cuts].sort((a, b) => a - b);

  const out: Piece[] = [];
  points.forEach((start, i) => {
    for (const page_id of chips.get(start) ?? []) out.push({ type: "cite", number: numbers.get(page_id) ?? 0, page_id });
    const end = points[i + 1];
    if (end === undefined || hidden.some(([s, e]) => s <= start && end <= e)) return;
    const piece = text.slice(start, end).replace(/\*\*/g, "");
    if (!piece) return;
    out.push({
      type: "text",
      text: piece,
      mention: mentions.find((m) => m.char_start <= start && end <= m.char_end)?.entity_kind,
      wrong: answer.wrong_facts.find((w) => w.start <= start && end <= w.end),
    });
  });
  return out;
}

/** One line per wrong fact: an answer can repeat the same wrong statement. */
export function distinctWrongFacts(facts: WrongFact[]): WrongFact[] {
  return facts.filter((w, i) => facts.findIndex((x) => x.fact === w.fact && x.said === w.said) === i);
}

/** Answers citing the page, or all of them. Those that show something to act on come first. */
export function answersFor(answers: SourceAnswer[], page: SourcePage | null): SourceAnswer[] {
  const rows = page ? answers.filter((a) => page.observation_ids.includes(a.observation_id)) : answers;
  const weight = (a: SourceAnswer) => {
    const named = new Set(a.mentions.map((m) => m.entity_kind));
    return (a.wrong_facts.length > 0 ? 2 : 0) + (named.has("competitor") && !named.has("self") ? 1 : 0);
  };
  return [...rows].sort((a, b) => weight(b) - weight(a));
}

/** The questions whose answers cite the page. */
export function questionsOf(page: Pick<SourcePage, "observation_ids"> | undefined, answers: SourceAnswer[]): Set<string> {
  const citing = new Set(page?.observation_ids);
  return new Set(answers.filter((a) => citing.has(a.observation_id)).map((a) => a.query_id));
}
