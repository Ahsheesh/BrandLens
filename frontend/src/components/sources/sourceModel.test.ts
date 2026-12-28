import { describe, expect, it } from "vitest";
import type { Citation, Mention, SourceAnswer, SourcePage } from "../../api/types";
import { answersFor, citedPages, distinctWrongFacts, hostOf, isLinkable, questionsOf, replayPieces } from "./sourceModel";

const cite = (page_id: string, start: number | null, end: number | null): Citation => ({ page_id, url: `https://${page_id}.test/`, title: page_id, start, end });
const mention = (entity_kind: Mention["entity_kind"], char_start: number, char_end: number) => ({ entity_kind, char_start, char_end }) as Mention;
const answer = (response_text: string, rest: Partial<SourceAnswer> = {}) =>
  ({ observation_id: "o1", response_text, mentions: [], citations: [], wrong_facts: [], ...rest }) as SourceAnswer;
const text = (a: SourceAnswer) => replayPieces(a).map((p) => (p.type === "text" ? p.text : `<${p.number}>`)).join("");

describe("page addresses", () => {
  it("links only real http(s) pages", () => {
    expect(isLinkable("https://guide.in/best")).toBe(true);
    expect(isLinkable("https://city-guide.example/best")).toBe(false);
    expect(isLinkable("javascript:alert(1)")).toBe(false);
    expect(isLinkable("not a url")).toBe(false);
  });
  it("shows the site name", () => {
    expect(hostOf("https://www.guide.in/best")).toBe("guide.in");
    expect(hostOf("odd")).toBe("odd");
  });
});

describe("replayPieces", () => {
  it("numbers pages by first appearance and swaps the marks for chips", () => {
    const a = answer("Try Acme [3] or Zed [1].", { citations: [cite("b", 20, 23), cite("a", 9, 12), cite("a", null, null)] });
    expect(citedPages(a.citations).map((p) => p.page_id)).toEqual(["a", "b"]);
    expect(text(a)).toBe("Try Acme<1> or Zed<2>.");
  });
  it("keeps brackets that are not citations, and always drops browser marks", () => {
    expect(text(answer("Open [2] shops【1†L3】"))).toBe("Open [2] shops");
  });
  it("hides a cited link but keeps cited prose", () => {
    const link = "Acme is good ([guide](https://guide.in/x)).";
    expect(text(answer(link, { citations: [cite("a", 13, link.length - 1)] }))).toBe("Acme is good<1>.");
    expect(text(answer("Acme is good.", { citations: [cite("a", 0, 12)] }))).toBe("Acme is good<1>.");
  });
  it("marks names and wrong statements, without bold markers", () => {
    const wrong = { fact: "hours", said: "1 pm", start: 0, end: 21 };
    const pieces = replayPieces(answer("**Acme** opens at 1 pm. Bye", { mentions: [mention("self", 2, 6)], wrong_facts: [wrong] }));
    expect(pieces[0]).toEqual({ type: "text", text: "Acme", mention: "self", wrong });
    expect(pieces.at(-1)).toMatchObject({ wrong: undefined });
  });
  it("never splits a name, and copes with positions past the end", () => {
    const a = answer("Acme Vada", { mentions: [mention("competitor", 0, 9)], citations: [cite("a", 0, 4), cite("b", 0, 99)] });
    expect(replayPieces(a).map((p) => p.type)).toEqual(["text", "cite", "cite"]);
  });
});

it("shows answers with something to act on first, and narrows to one page", () => {
  const rows = [
    answer("", { observation_id: "plain" }),
    answer("", { observation_id: "rival", mentions: [mention("competitor", 0, 1)] }),
    answer("", { observation_id: "wrong", wrong_facts: [{ fact: "hours", said: "x", start: 0, end: 1 }] }),
  ];
  expect(answersFor(rows, null).map((a) => a.observation_id)).toEqual(["wrong", "rival", "plain"]);
  expect(answersFor(rows, { observation_ids: ["plain"] } as SourcePage).map((a) => a.observation_id)).toEqual(["plain"]);
});

it("lists a repeated wrong statement once", () => {
  const w = { fact: "hours", said: "1 pm", start: 0, end: 5 };
  expect(distinctWrongFacts([w, { ...w, start: 9, end: 14 }, { ...w, said: "2 pm" }])).toHaveLength(2);
});

it("knows which questions a page is behind", () => {
  const answer = (observation_id: string, query_id: string) => ({ observation_id, query_id }) as never;
  const answers = [answer("b", "q10"), answer("a", "q2"), answer("c", "q10")];
  expect([...questionsOf({ observation_ids: ["b", "c"] }, answers)]).toEqual(["q10"]);
  expect(questionsOf(undefined, answers).size).toBe(0);
});
