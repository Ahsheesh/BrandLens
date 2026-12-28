// An AI's answer cut into paragraphs, headings, lists and tables, keeping each piece's place in the
// original text so the names found in it can still be marked. Pure; the text is never treated as HTML.
import type { Mention } from "../../api/types";

/** A stretch of the answer: `text` starts at `from` in the original. */
export interface Piece {
  from: number;
  text: string;
}

export type Block =
  | { kind: "p"; lines: Piece[] }
  | { kind: "heading"; line: Piece }
  | { kind: "list"; ordered: boolean; items: { line: Piece; depth: number; n: number | null }[] }
  | { kind: "table"; head: Piece[] | null; rows: Piece[][] };

const HEADING = /^\s*#{1,6}\s+/;
const BOLD_LINE = /^\s*\*\*[^*]+\*\*:?\s*$/;
const BULLET = /^(\s*)[-*•+]\s+/;
const NUMBER = /^(\s*)(\d{1,3})[.)]\s+/;
const DIVIDER = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*```/;

function cells(line: Piece): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const part of line.text.split("|")) {
    const lead = part.length - part.trimStart().length;
    out.push({ from: line.from + at + lead, text: part.trim() });
    at += part.length + 1;
  }
  // The bars at both ends leave an empty cell each.
  if (line.text.trimStart().startsWith("|")) out.shift();
  if (line.text.trimEnd().endsWith("|")) out.pop();
  return out;
}

export function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  let at = 0;
  const push = (b: Block) => {
    blocks.push(b);
    open = b;
  };
  for (const raw of text.split("\n")) {
    const from = at;
    at += raw.length + 1;
    const line = raw.replace(/\s+$/, "");
    const cut = (n: number): Piece => ({ from: from + n, text: line.slice(n) });
    const now = open as Block | null;
    if (!line.trim() || FENCE.test(line) || RULE.test(line)) {
      // A blank line inside a list doesn't end it: AIs often space their items out.
      if (now?.kind !== "list") open = null;
      continue;
    }
    const number = NUMBER.exec(line);
    const bullet = number ? null : BULLET.exec(line);
    if (line.trimStart().startsWith("|")) {
      if (now?.kind !== "table") push({ kind: "table", head: null, rows: [cells(cut(0))] });
      else if (DIVIDER.test(line)) {
        if (!now.head && now.rows.length === 1) now.head = now.rows.pop()!;
      } else now.rows.push(cells(cut(0)));
    } else if (HEADING.test(line)) {
      push({ kind: "heading", line: cut(HEADING.exec(line)![0].length) });
      open = null;
    } else if (BOLD_LINE.test(line)) {
      push({ kind: "heading", line: cut(0) });
      open = null;
    } else if (number || bullet) {
      const m = (number ?? bullet)!;
      const depth = Math.min(2, Math.floor(m[1].length / 2));
      const item = { line: cut(m[0].length), depth, n: number ? Number(number[2]) : null };
      if (now?.kind === "list") now.items.push(item);
      else push({ kind: "list", ordered: !!number, items: [item] });
    } else if (now?.kind === "p") now.lines.push(cut(0));
    else if (now?.kind === "list" && /^\s{2,}/.test(line)) {
      // An indented line under an item belongs to it.
      now.items.push({ line: cut(line.length - line.trimStart().length), depth: 1, n: null });
    } else push({ kind: "p", lines: [cut(0)] });
  }
  return blocks;
}

/** The names that fall inside this piece, with their places counted from its start. */
export function mentionsIn(mentions: Mention[], piece: Piece): Mention[] {
  const end = piece.from + piece.text.length;
  return mentions
    .filter((m) => m.char_start < end && m.char_end > piece.from)
    .map((m) => ({ ...m, char_start: Math.max(0, m.char_start - piece.from), char_end: Math.min(piece.text.length, m.char_end - piece.from) }));
}
