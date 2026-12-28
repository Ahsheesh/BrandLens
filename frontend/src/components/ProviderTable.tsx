import type { ProviderBreakdown } from "../api/types";
import { useFormat, useT } from "../i18n";

export function ProviderTable({
  providers,
  labelOf = (id: string) => id,
}: {
  providers: ProviderBreakdown[];
  labelOf?: (id: string) => string;
}) {
  const t = useT();
  const fmt = useFormat();
  if (providers.length === 0) return <p className="muted">{t("dashboard.providers.empty")}</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("dashboard.providers.ai")}</th>
            <th scope="col" className="num">
              {t("dashboard.providers.coverage")}
            </th>
            <th scope="col" className="num">
              {t("dashboard.providers.answers")}
            </th>
            <th scope="col" className="num">
              {t("dashboard.providers.mentions")}
            </th>
          </tr>
        </thead>
        <tbody>
          {providers.map((p) => (
            <tr key={p.provider_id}>
              <th scope="row">
                {labelOf(p.provider_id)}
                {labelOf(p.provider_id) !== p.provider_id && <code>{p.provider_id}</code>}
              </th>
              <td className="num">{fmt.percent(p.coverage, 1)}</td>
              <td className="num">{fmt.number(p.observation_count)}</td>
              <td className="num">{fmt.number(p.mentioned_count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
