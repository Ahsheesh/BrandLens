import { describe, expect, it } from "vitest";
import type { Mention } from "../../api/types";
import { mentionsIn, toBlocks } from "./blocks";

const text = "## Top picks\n\nHere you go.\n\n1. **Ashok** near Dadar\n\n2. Jumbo\n  - cheap\n\n| Name | Area |\n|---|---|\n| Ashok | Dadar |";

describe("an answer as blocks", () => {
  const blocks = toBlocks(text);

  it("finds headings, paragraphs, lists and tables", () => {
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "p", "list", "table"]);
    const list = blocks[2];
    if (list.kind !== "list") throw new Error("no list");
    expect(list.items.map((i) => [i.n, i.depth])).toEqual([[1, 0], [2, 0], [null, 1]]);
    const table = blocks[3];
    if (table.kind !== "table") throw new Error("no table");
    expect(table.head!.map((c) => c.text)).toEqual(["Name", "Area"]);
    expect(table.rows).toHaveLength(1);
  });

  it("keeps every piece where it was in the answer", () => {
    for (const b of blocks) {
      const pieces = b.kind === "p" ? b.lines : b.kind === "heading" ? [b.line] : b.kind === "list" ? b.items.map((i) => i.line) : [...b.head!, ...b.rows.flat()];
      for (const p of pieces) expect(text.slice(p.from, p.from + p.text.length)).toBe(p.text);
    }
  });

  it("moves a name's place into its piece", () => {
    const at = text.indexOf("Ashok");
    const m: Mention = { entity_id: "a", entity_kind: "competitor", rank: 1, char_start: at, char_end: at + 5, is_passing_mention: false };
    const list = blocks[2];
    if (list.kind !== "list") throw new Error("no list");
    const [found] = mentionsIn([m], list.items[0].line);
    expect(list.items[0].line.text.slice(found.char_start, found.char_end)).toBe("Ashok");
  });

  it("leaves HTML as words", () => {
    expect(toBlocks("<img src=x onerror=alert(1)>")).toEqual([{ kind: "p", lines: [{ from: 0, text: "<img src=x onerror=alert(1)>" }] }]);
  });
});
