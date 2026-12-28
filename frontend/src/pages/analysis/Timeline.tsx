// Every check as a tree on the same ground, as tall as its score, with a light at the top. Drag along them, or use the
// arrow keys, to move through time. The line through a light is the likely range.
import type { CSSProperties } from "react";
import type { Snapshot } from "../../api/types";
import { useShortDate } from "../../components/dashboard/helpers";
import { headline, isBreak, viDigits } from "../../components/dashboard/visibility";
import type { TreeModel } from "../../tree/model";
import { Portrait } from "../../tree/Portrait";
import { useFormat, useT } from "../../i18n";

/** A top for the scale that leaves headroom: scores are often small, and 0–100 would flatten them. */
export function scaleTop(highest: number): number {
  const need = Math.max(1, highest * 1.15);
  const step = need <= 10 ? 2 : need <= 30 ? 5 : need <= 60 ? 10 : 20;
  return Math.min(100, Math.ceil(need / step) * step);
}

/** More checks than this and only the first, the last and the chosen one have a tree. */
const MOST_TREES = 8;

export function Timeline({ checks, models, at, onPick }: { checks: Snapshot[]; models: Map<string, TreeModel>; at: number; onPick: (i: number) => void }) {
  const t = useT();
  const fmt = useFormat();
  const shortDate = useShortDate();
  const heads = checks.map(headline);
  const top = scaleTop(Math.max(...heads.map((h) => h.hi)));
  const last = checks.length - 1;
  const x = (i: number) => (last === 0 ? 0.5 : i / last);
  const y = (v: number) => `${((v / top) * 100).toFixed(2)}%`;
  const say = (i: number) =>
    t("analysis.point", {
      date: shortDate(checks[i].collection_completed_at),
      score: fmt.number(Number(heads[i].value.toFixed(viDigits(heads[i].value)))),
      lo: fmt.number(Math.round(heads[i].lo)),
      hi: fmt.number(Math.round(heads[i].hi)),
    });

  // A thread from light to light, cut where the questions or the AIs changed: those scores don't compare.
  const threads = checks.reduce<string[]>((lines, c, i) => {
    const at = `${x(i).toFixed(4)},${(1 - heads[i].value / top).toFixed(4)}`;
    if (i === 0 || isBreak(checks[i - 1], c)) lines.push(at);
    else lines[lines.length - 1] += ` ${at}`;
    return lines;
  }, []);

  return (
    <div className="past" style={{ "--gap": last ? 1 / last : 1 } as CSSProperties}>
      <div className="past-plot">
        {[top / 2, top].map((v) => (
          <span key={v} className="past-grid num" style={{ bottom: y(v) }} aria-hidden="true">
            {fmt.number(v)}
          </span>
        ))}
        {checks.map((s, i) => {
          const model = checks.length <= MOST_TREES || i === 0 || i === last || i === at ? models.get(s.run_id) : undefined;
          return (
            model && (
              <span key={s.run_id} className={`past-tree${i === at ? " is-on" : ""}`} style={{ "--x": x(i), "--v": heads[i].value / top } as CSSProperties} aria-hidden="true">
                <Portrait model={model} spread={0.8} />
              </span>
            )
          );
        })}
        <svg className="past-thread" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {threads.map((points) => (
            <polyline key={points} points={points} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {checks.map((s, i) => (
          <div key={s.run_id} className={`past-check${i === at ? " is-on" : ""}`} style={{ "--x": x(i), "--h": y(heads[i].value), "--lo": y(heads[i].lo), "--hi": y(heads[i].hi) } as CSSProperties} aria-hidden="true">
            <i className="past-range" />
            <i className="past-light" />
            {i === at && <b className="past-score num">{fmt.number(Number(heads[i].value.toFixed(viDigits(heads[i].value))))}</b>}
            {(i === 0 || i === last || i === at) && <span className="past-date">{shortDate(s.collection_completed_at)}</span>}
          </div>
        ))}
        {checks.slice(1).map((s, i) => isBreak(checks[i], s) && <i key={s.run_id} className="past-break" style={{ "--x": (x(i) + x(i + 1)) / 2 } as CSSProperties} aria-hidden="true" />)}
        {last > 0 && (
          <input type="range" min={0} max={last} step={1} value={at} onChange={(e) => onPick(Number(e.target.value))} aria-label={t("analysis.pick")} aria-valuetext={say(at)} />
        )}
      </div>
    </div>
  );
}
