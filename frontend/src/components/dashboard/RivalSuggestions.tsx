import { useState } from "react";
import { chooseRival, getRivals } from "../../api/client";
import type { RivalChoice, RivalsResponse } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { T, useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { toast } from "../Toaster";
import { TopN } from "../ui/TopN";

const TOP_RIVALS = 3;

/** Shops the latest answers keep naming that the brand doesn't track yet, each with Track / Not a rival. */
export function RivalSuggestions({ brandKey, version, onTracked }: { brandKey: string; version: string; onTracked: () => void }) {
  const t = useT();
  const state = useAsync(() => getRivals(brandKey), [brandKey, version]);
  // An extra on the page: when it can't load, the comparison above still stands on its own.
  if (state.status === "loading") return <p className="status" role="status">{t("modules.rivals.looking")}</p>;
  return state.status === "ready" ? <Suggestions key={`${brandKey}|${version}`} brandKey={brandKey} first={state.data} onTracked={onTracked} /> : null;
}

function Suggestions({ brandKey, first, onTracked }: { brandKey: string; first: RivalsResponse; onTracked: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const [data, setData] = useState(first);
  const [busy, setBusy] = useState<string | null>(null);

  async function choose(name: string, choice: RivalChoice) {
    setBusy(name);
    try {
      setData(await chooseRival(brandKey, name, choice));
      if (choice !== "dismiss") onTracked();
      toast(t(choice === "track" ? "modules.rivals.tracked" : choice === "dismiss" ? "modules.rivals.dismissed" : "modules.rivals.undone", { name }));
    } catch (err) {
      toast(err instanceof Error ? err.message : t("modules.rivals.error"));
    } finally {
      setBusy(null);
    }
  }

  const undo = [...data.added, ...data.dismissed];
  if (data.rivals.length === 0 && undo.length === 0) return null;
  return (
    <section className="panel" aria-labelledby={data.rivals.length > 0 ? "others-title" : undefined}>
      {data.rivals.length > 0 && (
        <>
          <h2 id="others-title">{t("modules.rivals.title")}</h2>
          <p className="lede">
            {t("modules.rivals.intro")} {!data.can_track && t("modules.rivals.full")}
          </p>
          <div className="lines">
            <TopN
              items={data.rivals}
              n={TOP_RIVALS}
              render={(r) => (
                <div key={r.name} className="stranger">
                  <div>
                    <p>
                      <T k="modules.rivals.line" vars={{ name: r.name, n: fmt.number(r.answers), total: fmt.number(data.total_answers) }} />
                    </p>
                    <Details>
                      <p className="muted small">{t("modules.rivals.range", { q: fmt.number(r.questions), low: fmt.percent(r.ci[0]), high: fmt.percent(r.ci[1]) })}</p>
                    </Details>
                  </div>
                  <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null || !data.can_track} onClick={() => choose(r.name, "track")} aria-label={t("modules.rivals.trackAria", { name: r.name })}>
                    {t("modules.rivals.track")}
                  </button>
                  <button type="button" className="btn btn-ghost btn-small" disabled={busy !== null} onClick={() => choose(r.name, "dismiss")} aria-label={t("modules.rivals.dismissAria", { name: r.name })}>
                    {t("modules.rivals.dismiss")}
                  </button>
                </div>
              )}
            />
          </div>
        </>
      )}
      {undo.length > 0 && (
        <ul className="small">
          {undo.map((name) => (
            <li key={name}>
              {t(data.added.includes(name) ? "modules.rivals.isTracked" : "modules.rivals.isDismissed", { name })}{" "}
              <button type="button" className="link-quiet" disabled={busy !== null} onClick={() => choose(name, "reset")} aria-label={t("modules.rivals.undoAria", { name })}>
                {t("modules.rivals.undo")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
