import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createCampaign, getFacts, getSourceAnswers, getSourceMap, listCampaigns, listSourceServices } from "../../api/client";
import type { SourceCheck, SourcePage } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { campaignHref, indexCampaigns } from "../../components/campaign/CampaignIndex";
import { ModuleShell } from "../../components/module/ModuleShell";
import { AnswerReplay } from "../../components/sources/AnswerReplay";
import { SourceCheckPanel } from "../../components/sources/SourceCheckPanel";
import { SourcePageCard } from "../../components/sources/SourcePageCard";
import { answersFor } from "../../components/sources/sourceModel";
import { toast } from "../../components/Toaster";
import { TopN } from "../../components/ui/TopN";
import { T, useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { scrollBehavior } from "../../settings/motion";
import { useBrandData } from "./BrandContext";

const TOP_ANSWERS = 2;

/**
 * The Source Map: which web pages AI answers cite, which of them name rivals but not you, and the
 * answers themselves. A separate measurement (web search on) that never enters the Visibility
 * Index. The URL is the state: ?check=<id> (default: the newest) and ?page=<id> (a selected page).
 */
export function SourcesPage() {
  const t = useT();
  const { brandKey } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const [version, setVersion] = useState(0);

  const services = useAsync(listSourceServices, []);
  const map = useAsync(() => getSourceMap(brandKey, checkId), [brandKey, checkId, version]);
  const data = map.status === "ready" ? map.data : null;

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);

  const failed = map.status === "error" ? map.error : services.status === "error" ? services.error : null;

  return (
    <ModuleShell id="gaps" sub={{ title: t("sources.title"), blurb: t("sources.blurb") }}>
      {failed !== null && (
        <div className="alert alert-error" role="alert">
          {t("sources.loadError")}
          <Details>
            {" "}
            <span className="small" lang="en">
              {failed instanceof Error ? failed.message : String(failed)}
            </span>
          </Details>
        </div>
      )}
      {services.status === "ready" && (
        <SourceCheckPanel
          brandKey={brandKey}
          services={services.data}
          questionCount={data?.question_count ?? 0}
          hasCheck={!!data?.check}
          onDone={onDone}
        />
      )}
      {map.status === "loading" && <p className="status">{t("sources.loading")}</p>}
      {data?.check && <CheckView key={data.check.check_id} brandKey={brandKey} check={data.check} checks={data.checks} />}
    </ModuleShell>
  );
}

function CheckView({ brandKey, check, checks }: { brandKey: string; check: SourceCheck; checks: { check_id: string; created_at: string; provider_label: string; data_origin: string }[] }) {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const answersId = useId();
  const answersRef = useRef<HTMLDivElement>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  const practice = check.data_origin === "synthetic";
  const { counts, pages } = check;
  const selected = pages.find((p) => p.page_id === params.get("page")) ?? null;
  const gaps = pages.filter((p) => p.status === "gap").length;

  const answers = useAsync(() => getSourceAnswers(brandKey, check.check_id), [brandKey, check.check_id]);
  const facts = useAsync(() => getFacts(brandKey), [brandKey]);
  const campaigns = useAsync(() => listCampaigns(brandKey), [brandKey]);
  const campaignOf = useMemo(() => indexCampaigns(campaigns.status === "ready" ? campaigns.data : []), [campaigns]);
  const shown = answers.status === "ready" ? answersFor(answers.data, selected) : [];

  const setParam = (name: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (name === "check") next.delete("page"); // it belongs to the old check
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );

  // Stacked panes (narrow screens): picking a page brings its answers into view.
  const picked = useRef(false);
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    const top = answersRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.66) answersRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }, [selected]);

  function fix(page: SourcePage) {
    if (!page.recommendation_id) return;
    setFixing(page.page_id);
    createCampaign(brandKey, page.recommendation_id)
      .then(({ campaign }) => navigate(campaignHref(brandKey, campaign.campaign_id)))
      .catch(() => {
        toast(t("sources.page.fixFailed"));
        setFixing(null);
      });
  }

  return (
    <>
      <div className="source-meta">
        <span className={`badge ${practice ? "badge-synthetic" : "badge-live"}`}>{practice ? t("pages.origin.synthetic") : check.provider_label}</span>
        <span>{t("sources.check.when", { date: fmt.date(check.created_at) })}</span>
        <Details>{!practice && <code className="answer-model">{check.model_versions.join(", ")}</code>}</Details>
        {checks.length > 1 && (
          <label className="source-checks">
            <span className="sr-only">{t("sources.check.choose")}</span>
            <select value={check.check_id} onChange={(e) => setParam("check", e.target.value)}>
              {checks.map((c) => (
                <option key={c.check_id} value={c.check_id}>
                  {fmt.date(c.created_at)} · {c.data_origin === "synthetic" ? t("pages.origin.synthetic") : c.provider_label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {practice && (
        <div className="alert alert-synthetic" role="note">
          {t("sources.note.practice")}
        </div>
      )}
      {!check.provider_tested && (
        <div className="alert alert-warn" role="note">
          {t("sources.note.untested", { service: check.provider_label })}
        </div>
      )}
      {check.status === "partial" && (
        <div className="alert alert-warn" role="note">
          {t("sources.note.partial", { done: fmt.number(counts.questions_answered), total: fmt.number(counts.questions_asked) })}
        </div>
      )}
      {counts.answers_with_unmapped_marks > 0 && (
        <div className="alert alert-warn" role="note">
          {t.n("sources.note.unmapped", counts.answers_with_unmapped_marks, { total: fmt.number(counts.answers) })}
        </div>
      )}

      <p className="source-lead">
        {pages.length === 0 ? (
          t("sources.lead.noPages")
        ) : gaps === 0 ? (
          t("sources.lead.noGaps")
        ) : (
          <T k={gaps === 1 ? "sources.lead.gaps_one" : "sources.lead.gaps_other"} vars={{ n: fmt.number(gaps), total: fmt.number(pages.length) }} />
        )}
      </p>

      <div className="gaps-layout">
        <section className="gaps-pane gaps-list-pane" aria-labelledby={`${answersId}-pages`}>
          <div className="module-section-head">
            <div>
              <h2 id={`${answersId}-pages`}>
                {t("sources.pages.title")} <span className="count">{fmt.number(pages.length)}</span>
              </h2>
              <p>{t("sources.pages.hint")}</p>
            </div>
          </div>
          <ol className="source-pages">
            {pages.map((page, i) => (
              <SourcePageCard
                key={page.page_id}
                page={page}
                position={i + 1}
                entities={check.entities}
                selected={page === selected}
                onSelect={() => {
                  picked.current = page !== selected;
                  setParam("page", page === selected ? null : page.page_id);
                }}
                campaign={page.recommendation_id ? campaignOf.get(page.recommendation_id) : undefined}
                fixing={fixing}
                onFix={() => fix(page)}
                brandKey={brandKey}
                controlsId={answersId}
              />
            ))}
          </ol>
        </section>

        <section id={answersId} ref={answersRef} className="gaps-pane gaps-evidence-pane" aria-labelledby={`${answersId}-title`}>
          <div className="module-section-head">
            <div>
              <h2 id={`${answersId}-title`}>{t("sources.replay.title")}</h2>
              <p role="status">
                {selected ? t("sources.replay.forPage", { page: selected.title || selected.url }) : t("sources.replay.hint")}
              </p>
            </div>
          </div>
          {answers.status === "loading" && <p className="status">{t("sources.loading")}</p>}
          {answers.status === "error" && (
            <div className="alert alert-error" role="alert">
              {t("sources.replay.loadError")}
            </div>
          )}
          <TopN
            key={selected?.page_id ?? "all"}
            items={shown}
            n={TOP_ANSWERS}
            render={(a) => (
              <AnswerReplay
                key={a.observation_id}
                answer={a}
                facts={facts.status === "ready" ? facts.data : null}
                practice={practice}
                selectedPage={selected?.page_id ?? null}
              />
            )}
          />
        </section>
      </div>

      <p className="muted small source-foot">
        {t("sources.foot.separate")} {!practice && t("sources.foot.api")}
      </p>
    </>
  );
}
