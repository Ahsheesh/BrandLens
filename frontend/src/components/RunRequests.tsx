import { getRunCalls } from "../api/client";
import { useAsync } from "../api/useAsync";
import { useFormat, useT } from "../i18n";

/** What one run sent to each real AI, from the request log: retries, failures, time and list-price cost. */
export function RunRequests({ brandKey, runId }: { brandKey: string; runId: string }) {
  const t = useT();
  const fmt = useFormat();
  const state = useAsync(() => getRunCalls(brandKey, runId), [brandKey, runId]);
  if (state.status === "loading") return null;
  const rows = state.status === "ready" ? state.data : [];
  const total = rows.reduce((sum, r) => sum + (r.cost_usd ?? 0), 0);
  const unpriced = rows.reduce((sum, r) => sum + r.unpriced, 0);
  const seconds = (ms: number | null) => (ms === null ? "—" : `${fmt.number(ms / 1000, 1)} s`);
  return (
    <>
      <h3 className="dash-sub">{t("dashboard.requests.title")}</h3>
      {state.status === "error" ? (
        <p className="muted small">{t("dashboard.requests.loadError")}</p>
      ) : rows.length === 0 ? (
        <p className="muted small">{t("dashboard.requests.empty")}</p>
      ) : (
        <>
          <div className="card card-flush">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">{t("dashboard.providers.ai")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.sent")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.retries")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.failed")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.median")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.slowest")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.tokens")}</th>
                  <th scope="col" className="num">{t("dashboard.requests.cost")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.provider_id}>
                    <th scope="row">
                      {r.label}
                      {r.models.map((m) => (
                        <code key={m} className="provider-id">
                          {m}
                        </code>
                      ))}
                    </th>
                    <td className="num">{fmt.number(r.requests)}</td>
                    <td className="num">{fmt.number(r.retries)}</td>
                    <td className="num">
                      {fmt.number(r.requests - r.answered)}
                      {Object.entries(r.errors).map(([code, n]) => (
                        <div key={code} className="muted small" lang="en">
                          {code} {fmt.number(n)}
                        </div>
                      ))}
                    </td>
                    <td className="num">{seconds(r.median_latency_ms)}</td>
                    <td className="num">{seconds(r.max_latency_ms)}</td>
                    <td className="num">{fmt.number(r.total_tokens)}</td>
                    <td className="num">{r.cost_usd === null ? "—" : fmt.usd(r.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            {t("dashboard.requests.costNote", { cost: fmt.usd(total) })}
            {unpriced > 0 && <> {t.n("dashboard.requests.unpriced", unpriced)}</>}
          </p>
        </>
      )}
    </>
  );
}
