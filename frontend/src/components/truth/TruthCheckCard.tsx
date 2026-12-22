import { Link } from "react-router-dom";
import { getFacts, getTruthCheck } from "../../api/client";
import type { BrandFacts, FactCheck, Gap } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { evidenceHref } from "../../format";
import { T, useFormat, useT } from "../../i18n";
import { brandHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { TopN } from "../ui/TopN";
import { confirmedValue, factName, factState, sortChecks } from "./factsModel";

const TOP_FACTS = 3;

/** What the AI answers of one run get wrong about the business, against the facts its owner confirmed.
 * Reads stored answers only; opening it never asks an AI anything. */
export function TruthCheckCard({ brandKey, runId, gaps, labelOf }: { brandKey: string; runId: string; gaps: Gap[]; labelOf: (id: string) => string }) {
  const t = useT();
  const state = useAsync(() => Promise.all([getTruthCheck(brandKey, runId), getFacts(brandKey)]), [brandKey, runId]);
  const factsHref = `${brandHref(brandKey, "details")}#facts`;
  if (state.status === "loading") return null;

  let body;
  if (state.status === "error") {
    body = <p className="muted">{t("modules.truth.unavailable")}</p>;
  } else {
    const [check, facts] = state.data;
    if (!check.confirmed) {
      body = (
        <>
          <p>{t("modules.truth.confirmFirst")}</p>
          <TransitionLink to={factsHref} className="btn btn-primary">
            {t("modules.truth.confirmCta")}
          </TransitionLink>
        </>
      );
    } else {
      const rows = sortChecks(check.facts);
      const wrongCount = rows.filter((c) => c.wrong > 0).length;
      const settled = rows.some((c) => c.stated > 0);
      body = (
        <>
          <p className="truth-lead">
            {wrongCount > 0 ? <T k={wrongCount === 1 ? "modules.truth.lead_one" : "modules.truth.lead_other"} vars={{ n: wrongCount, total: rows.length }} /> : t(settled ? "modules.truth.allRight" : "modules.truth.nothingStated")}
          </p>
          {check.data_origin === "synthetic" && <p className="muted small">{t("modules.truth.practice")}</p>}
          {check.by_name_answers === 0 && <p className="muted small">{t(facts.ask_in_checks ? "modules.truth.notAskedYet" : "modules.truth.askingOff")}</p>}
          <div className="truth-list">
            <TopN
              items={rows}
              n={TOP_FACTS}
              render={(c) => <FactRow key={c.fact} check={c} facts={facts} brandKey={brandKey} runId={runId} hasGap={gaps.some((g) => g.detail?.fact === c.fact)} labelOf={labelOf} />}
            />
          </div>
          <Link to={factsHref} className="link-quiet">
            {t("modules.truth.editFacts")}
          </Link>
        </>
      );
    }
  }
  return (
    <section className="card truth-card" aria-labelledby="truth-title">
      <p className="eyebrow">{t("modules.truth.eyebrow")}</p>
      <h2 id="truth-title">{t("modules.truth.title")}</h2>
      {body}
    </section>
  );
}

function FactRow({ check: c, facts, brandKey, runId, hasGap, labelOf }: { check: FactCheck; facts: BrandFacts; brandKey: string; runId: string; hasGap: boolean; labelOf: (id: string) => string }) {
  const t = useT();
  const fmt = useFormat();
  const state = factState(c);
  const example = c.examples[0];
  return (
    <div className="truth-row">
      <div className="truth-row-head">
        <span className="truth-fact">{factName(c.fact, t)}</span>
        <span className={`badge ${state === "wrong" ? "badge-warn" : state === "right" ? "badge-ok" : "badge-muted"}`}>{t(`modules.truth.state.${state}`)}</span>
      </div>
      <p className="truth-confirmed">{t("modules.truth.youSaid", { value: confirmedValue(c.fact, facts, t, fmt) })}</p>
      {c.wrong > 0 && c.ci && (
        <p>
          <T k="modules.truth.count" vars={{ wrong: fmt.number(c.wrong), stated: fmt.number(c.stated) }} />{" "}
          <span className="muted">{t("modules.truth.range", { low: fmt.percent(c.ci[0]), high: fmt.percent(c.ci[1]) })}</span>
        </p>
      )}
      {c.wrong === 0 && c.right > 0 && <p>{t("modules.truth.countRight", { right: fmt.number(c.right) })}</p>}
      {example && state !== "right" && (
        <blockquote className="truth-quote">
          <span lang="en">“{example.quote}”</span> <cite>{labelOf(example.provider_id)}</cite>
        </blockquote>
      )}
      {c.wrong > 0 && (
        <p className="truth-actions">
          <Link to={evidenceHref(brandKey, runId, c.evidence_refs)} className="link-quiet">
            {t("modules.truth.seeAnswers")}
          </Link>
          {hasGap && (
            <TransitionLink to={brandHref(brandKey, "recommendations")} className="link-quiet">
              {t("modules.truth.fix")}
            </TransitionLink>
          )}
        </p>
      )}
    </div>
  );
}
