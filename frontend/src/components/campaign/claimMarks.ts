// Where the words the claim check objects to sit in a text, so the editor can underline them. Pure.

export interface Piece {
  text: string;
  flagged: boolean;
}

export function markClaims(text: string, phrases: string[]): Piece[] {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const phrase of phrases) {
    const needle = phrase.trim().toLowerCase();
    if (!needle) continue;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) ranges.push([at, at + needle.length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const out: Piece[] = [];
  let from = 0;
  for (const [start, end] of ranges) {
    if (end <= from) continue;
    const s = Math.max(start, from);
    if (s > from) out.push({ text: text.slice(from, s), flagged: false });
    out.push({ text: text.slice(s, end), flagged: true });
    from = end;
  }
  if (from < text.length) out.push({ text: text.slice(from), flagged: false });
  return out;
}
