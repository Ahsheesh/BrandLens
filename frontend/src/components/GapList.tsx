import { Link } from "react-router-dom";
import type { Gap } from "../api/types";
import { evidenceHref } from "../format";
import { T, useFormat, useT } from "../i18n";
import { Details } from "../settings/details";
import { gapFinding, gapNumberPairs, gapScopeText, gapTypeText } from "./dashboard/helpers";
import { TopN } from "./ui/TopN";

const TOP_GAPS = 3;

const gapKey = (gap: Gap, index: number) => gap.gap_id ?? `idx-${index}`;

/** What a check found, by fixed rules (no AI decides this). Its id and raw numbers show in the Analytical view. */
export function GapList({ gaps, brandKey, runId, entities, selectedGapId, labelOf = (id: string) => id }: { gaps: Gap[]; brandKey: string; runId: string; entities?: Record<string, string>; selectedGapId?: string | null; labelOf?: (id: string) => string }) {
  const t = useT();
  const fmt = useFormat();
  if (gaps.length === 0) return <p>{t("dashboard.gaps.empty")}</p>;

  // The one a link points at is never behind "Show more".
  const selectedAt = gaps.findIndex((g, i) => gapKey(g, i) === selectedGapId);

  const row = (gap: Gap, i: number) => {
    const id = gapKey(gap, i);
    const refs = gap.evidence_refs ?? [];
    const finding = gapFinding(gap, t, fmt, entities, labelOf);
    return (
      <article key={id} id={`gap-${id}`} className={`line${selectedGapId === id ? " is-picked" : ""}`}>
        <h3>
          {gapTypeText(gap.gap_type, t)}
          {/* "Across everything we checked" says nothing the name doesn't, so overall gaps skip it. */}
          {gap.detail?.scope !== "overall" && <span className="chip">{gapScopeText(gap, t, entities, labelOf)}</span>}
        </h3>
        <p>
          <T k={finding.key} vars={finding.vars} />
        </p>
        <Details block>
          <dl className="kvs">
            {gapNumberPairs(gap, t, fmt).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="small muted">
            <code>{id}</code> {gap.is_inferred && <span className="chip chip-warn">{t("dashboard.gaps.inferred")}</span>}
          </p>
        </Details>
        {refs.length > 0 && (
          <Link to={evidenceHref(brandKey, runId, refs)} className="link-quiet">
            {t.n("dashboard.gaps.evidence", refs.length)}
          </Link>
        )}
      </article>
    );
  };

  return (
    <div className="lines">
      <TopN items={gaps} n={Math.max(TOP_GAPS, selectedAt + 1)} render={row} />
    </div>
  );
}
