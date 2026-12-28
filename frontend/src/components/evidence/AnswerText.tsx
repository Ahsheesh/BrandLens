// The AI's own words, set like a page: its headings, lists and tables, with the names marked. Text only;
// links in an answer stay as words, so where they point can be read and nothing is clickable.
import { Fragment, useMemo } from "react";
import type { Mention } from "../../api/types";
import { useT } from "../../i18n";
import { mentionsIn, toBlocks } from "./blocks";
import type { Piece } from "./blocks";
import { highlightMentions } from "./mentions";

export function AnswerText({ text, mentions, names }: { text: string; mentions: Mention[]; names: Record<string, string> }) {
  const t = useT();
  const blocks = useMemo(() => toBlocks(text), [text]);
  const words = (p: Piece) => highlightMentions(p.text, mentionsIn(mentions, p), names, t);

  return (
    <div className="ai-words words">
      {blocks.map((b, i) => {
        if (b.kind === "heading") return <h3 key={i}>{words(b.line)}</h3>;
        if (b.kind === "p")
          return (
            <p key={i}>
              {b.lines.map((l, j) => (
                <Fragment key={l.from}>
                  {j > 0 && <br />}
                  {words(l)}
                </Fragment>
              ))}
            </p>
          );
        if (b.kind === "list") {
          const List = b.ordered ? "ol" : "ul";
          return (
            <List key={i}>
              {b.items.map((item) => (
                <li key={item.line.from} data-depth={item.depth || undefined} value={b.ordered && item.n !== null ? item.n : undefined} data-plain={b.ordered && item.n === null ? true : undefined}>
                  {words(item.line)}
                </li>
              ))}
            </List>
          );
        }
        return (
          <div key={i} className="table-scroll" tabIndex={0}>
            <table>
              {b.head && (
                <thead>
                  <tr>
                    {b.head.map((c) => (
                      <th key={c.from} scope="col">
                        {words(c)}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {b.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((c) => (
                      <td key={c.from}>{words(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
