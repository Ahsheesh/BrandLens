import { useState } from "react";
import { chooseRival, getRivals } from "../../api/client";
import type { RivalChoice, RivalsResponse } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { T, useFormat, useT } from "../../i18n";
import { toast } from "../Toaster";
import { TopN } from "../ui/TopN";

const TOP_RIVALS = 3;

/** Shops the latest answers keep naming that the brand doesn't track yet, each with Track / Not a rival. */
export function RivalSuggestions({ brandKey, version, onTracked }: { brandKey: string; version: string; onTracked: () => void }) {
  const state = useAsync(() => getRivals(brandKey), [brandKey, version]);
  // An extra on the card: when it can't load, the comparison above still stands on its own.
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
    <div className="rivals">
      {data.rivals.length > 0 && (
        <>
          <h3 className="dash-sub">{t("modules.rivals.title")}</h3>
          <p className="section-note">{t("modules.rivals.intro")}</p>
          {!data.can_track && <p className="muted small">{t("modules.rivals.full")}</p>}
          <div className="rivals-list">
            <TopN
              items={data.rivals}
              n={TOP_RIVALS}
              render={(r) => (
                <div key={r.name} className="rivals-row">
                  <div>
                    <p>
                      <T k="modules.rivals.line" vars={{ name: r.name, n: fmt.number(r.answers), total: fmt.number(data.total_answers) }} />
                    </p>
                    <p className="muted small">
                      {t("modules.rivals.range", { q: fmt.number(r.questions), low: fmt.percent(r.ci[0]), high: fmt.percent(r.ci[1]) })}
                    </p>
                  </div>
                  <div className="rivals-actions">
                    <button type="button" className="btn btn-secondary btn-small" disabled={busy !== null || !data.can_track} onClick={() => choose(r.name, "track")} aria-label={t("modules.rivals.trackAria", { name: r.name })}>
                      {t("modules.rivals.track")}
                    </button>
                    <button type="button" className="btn btn-link" disabled={busy !== null} onClick={() => choose(r.name, "dismiss")} aria-label={t("modules.rivals.dismissAria", { name: r.name })}>
                      {t("modules.rivals.dismiss")}
                    </button>
                  </div>
                </div>
              )}
            />
          </div>
        </>
      )}
      {undo.length > 0 && (
        <ul className="rivals-undo">
          {undo.map((name) => (
            <li key={name} className="muted small">
              {t(data.added.includes(name) ? "modules.rivals.isTracked" : "modules.rivals.isDismissed", { name })}{" "}
              <button type="button" className="btn btn-link" disabled={busy !== null} onClick={() => choose(name, "reset")} aria-label={t("modules.rivals.undoAria", { name })}>
                {t("modules.rivals.undo")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
