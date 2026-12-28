import { Link } from "react-router-dom";
import type { Gap, Recommendation } from "../../api/types";
import { useT } from "../../i18n";
import { planHref } from "../module/modules";
import { useFixTitle } from "./useFixTitle";

/** The latest check's fixes, each one tap from a test of it. */
export function PickFix({ brandKey, fixes, gaps, entities, lead = false }: { brandKey: string; fixes: Recommendation[]; gaps: Gap[]; entities?: Record<string, string>; lead?: boolean }) {
  const t = useT();
  const fixTitle = useFixTitle(entities);
  return (
    <ul className="lines test-pick">
      {fixes.map((fix, i) => {
        const rival = gaps.find((g) => g.gap_id === fix.gap_id)?.detail.competitor_id;
        const title = fixTitle({ action: fix.action, competitor_id: typeof rival === "string" ? rival : null });
        return (
          <li key={fix.recommendation_id}>
            <b>{title}</b>
            <Link to={planHref(brandKey, "answers", fix.recommendation_id)} className={`btn ${lead && i === 0 ? "btn-primary" : "btn-secondary"}`} aria-label={t("experiments.testAria", { title })}>
              {t("experiments.test")}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
