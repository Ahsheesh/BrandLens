import type { ExperimentResult } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { plotAt, plotReach } from "./experimentModel";

/**
 * The two changes on one line each, around "no change": the questions the fix is for, and the others.
 * The shaded middle is too small for this test to notice. Every mark is also said in words.
 */
export function ChangePlot({ r }: { r: ExperimentResult }) {
  const t = useT();
  const fmt = useFormat();
  const signed = (x: number) => `${x > 0 ? "+" : ""}${fmt.number(x, 1)}`.replace("-", "−");
  const mde = r.primary?.mde ?? null;
  const rows = [
    { id: "targets", change: r.primary },
    { id: "others", change: r.comparison },
  ] as const;
  const reach = plotReach([mde, ...rows.flatMap((row) => row.change?.ci95 ?? [])]);

  return (
    <div className="plot">
      {rows.map(({ id, change }) => {
        if (change?.delta == null || !change.ci95) return null;
        const [lo, hi] = change.ci95;
        // A range of 0 to 0 means nothing moved, which is no certainty to draw.
        const flat = lo === hi;
        return (
          <div key={id} className={`plot-row is-${id}`}>
            <p>
              <b>{t(`experiments.plot.${id}`)}</b>
              <span>{flat ? t("experiments.plot.flat") : t("experiments.plot.change", { delta: signed(change.delta), lo: signed(lo), hi: signed(hi) })}</span>
            </p>
            <div className="plot-track" aria-hidden="true">
              {mde !== null && <span className="plot-noise" style={{ left: `${plotAt(-mde, reach)}%`, right: `${100 - plotAt(mde, reach)}%` }} />}
              <span className="plot-zero" />
              {!flat && <span className="plot-range" style={{ left: `${plotAt(lo, reach)}%`, width: `${plotAt(hi, reach) - plotAt(lo, reach)}%` }} />}
              <span className="plot-dot" style={{ left: `${plotAt(change.delta, reach)}%` }} />
            </div>
          </div>
        );
      })}
      <p className="plot-axis" aria-hidden="true">
        <span>{t("experiments.plot.fell")}</span>
        <span>{t("experiments.plot.same")}</span>
        <span>{t("experiments.plot.rose")}</span>
      </p>
      {mde !== null && <p className="small">{t("experiments.plot.mde", { n: fmt.number(mde, 1) })}</p>}
    </div>
  );
}
