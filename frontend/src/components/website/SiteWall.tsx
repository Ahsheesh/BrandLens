// On the wall: what AI can take from the shop's own page. Five things, a branch each; a stitched one isn't on the page.
import { useMemo, useState } from "react";
import { Tree } from "../../tree/Tree";
import type { TreeModel } from "../../tree/model";
import { useT } from "../../i18n";
import { PlantLabel } from "../../shell/Split";
import type { Seen } from "./websiteModel";

const HEADS = 14;

export function SiteWall({ rows, read }: { rows: { check: Seen; state: "yes" | "no" | "unknown" }[]; /** Whether a page has been read at all. */ read: boolean }) {
  const t = useT();
  const [at, setAt] = useState<number | null>(null);
  const model = useMemo<TreeModel>(
    () => ({
      ais: [],
      branches: rows.map((r) => {
        const yes = r.state === "yes";
        return {
          id: r.check,
          text: r.check,
          fill: yes ? 1 : 0,
          rival: 0,
          heard: 0,
          named: yes ? HEADS : 0,
          total: HEADS,
          others: [],
          answers: Array.from({ length: HEADS }, (_, i) => ({ id: `${r.check}-${i}`, ai: "", kind: yes ? "you" : "nobody", rivals: [] })),
        };
      }),
    }),
    [rows],
  );
  const missing = useMemo(() => new Set(rows.flatMap((r, i) => (r.state === "yes" ? [] : [i]))), [rows]);
  const found = rows.length - missing.size;
  const words = (i: number) => `${t(`website.seen.${rows[i].check}`)}: ${t(`website.seen.${rows[i].state}`)}`;

  return (
    <>
      <Tree model={model} label={t("website.seen.title")} valueText={words} hoped={missing} onChoose={setAt} />
      <PlantLabel>
        {at === null ? (
          <p className="label-score">
            <b>{read ? found : rows.length}</b>
            <span>
              <span>{read ? t("website.wall.of", { n: rows.length }) : t("website.wall.all")}</span>
              <span>{t("website.wall.hint")}</span>
            </span>
          </p>
        ) : (
          <>
            <p className="label-question">{t(`website.seen.${rows[at].check}`)}</p>
            <p className="label-verdict">{t(`website.seen.${rows[at].state}`)}</p>
          </>
        )}
      </PlantLabel>
    </>
  );
}
