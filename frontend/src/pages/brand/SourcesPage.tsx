import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createCampaign, getFacts, getSourceAnswers, getSourceMap, listCampaigns, listSourceServices } from "../../api/client";
import type { SourceAnswer, SourceCheck, SourceMapResponse, SourcePage } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { campaignHref, indexCampaigns } from "../../components/campaign/CampaignIndex";
import { CheckChooser } from "../../components/checks/CheckCard";
import { ModuleShell } from "../../components/module/ModuleShell";
import { AnswerReplay } from "../../components/sources/AnswerReplay";
import { RootsWall } from "../../components/sources/RootsWall";
import { SourceCheckPanel } from "../../components/sources/SourceCheckPanel";
import { answersFor, hostOf, questionsOf } from "../../components/sources/sourceModel";
import { SourcePageCard } from "../../components/sources/SourcePageCard";
import { toast } from "../../components/Toaster";
import { TopN } from "../../components/ui/TopN";
import { T, useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { PageLoading } from "../PageState";
import { useBrandData } from "./BrandContext";
import "../../styles/rivals.css";

const TOP_ANSWERS = 2;
const NONE: SourceAnswer[] = [];
const NO_PAGES: SourcePage[] = [];

/**
 * The pages AI answers cite, which of them name rivals but not you, and the answers that use them. A
 * measurement of its own (web search on) that never enters the score. ?check=<id> picks an older
 * check, ?page=<id> opens one page.
 */
export function SourcesPage() {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  const { brandKey } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const open = params.get("page");
  const [version, setVersion] = useState(0);
  const [fixing, setFixing] = useState<string | null>(null);

  const services = useAsync(listSourceServices, []);
  const map = useAsync(() => getSourceMap(brandKey, checkId), [brandKey, checkId, version]);
  const [data, setData] = useState<SourceMapResponse | null>(null);
  // The last answer stays on screen while a newer one loads, so nothing jumps.
  if (map.status === "ready" && map.data !== data) setData(map.data);
  const check = data?.check ?? null;

  const answers = useAsync(() => (check ? getSourceAnswers(brandKey, check.check_id) : Promise.resolve(NONE)), [brandKey, check?.check_id]);
  const all = answers.status === "ready" ? answers.data : NONE;
  const campaigns = useAsync(() => listCampaigns(brandKey), [brandKey]);
  const campaignOf = useMemo(() => indexCampaigns(campaigns.status === "ready" ? campaigns.data : []), [campaigns]);
  const pages = check?.pages ?? NO_PAGES;
  const feeds = useMemo(() => questionsOf(pages.find((p) => p.page_id === open), all), [pages, open, all]);

  const setParam = (name: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (name === "check") next.delete("page"); // it belongs to the old check
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);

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

  const failed = map.status === "error" ? map.error : services.status === "error" ? services.error : null;
  const leftOut = pages.filter((p) => p.status === "gap");
  const top = leftOut.find((p) => p.recommendation_id);
  const topCampaign = top?.recommendation_id ? campaignOf.get(top.recommendation_id) : undefined;

  return (
    <ModuleShell
      section="rivals"
      title={t("sources.title")}
      blurb={
        !check ? (
          t("sources.blurb")
        ) : pages.length === 0 ? (
          t("sources.lead.noPages")
        ) : leftOut.length === 0 ? (
          t("sources.lead.noGaps")
        ) : (
          <T k={leftOut.length === 1 ? "sources.lead.gaps_one" : "sources.lead.gaps_other"} vars={{ n: fmt.number(leftOut.length), total: fmt.number(pages.length) }} />
        )
      }
      wall={pages.length > 0 ? <RootsWall pages={pages} open={open} feeds={feeds} onOpen={(id) => setParam("page", id)} /> : undefined}
      actions={
        check && (
          <>
            {top && (
              <button type="button" className="btn btn-primary" disabled={fixing !== null} onClick={() => (topCampaign ? navigate(campaignHref(brandKey, topCampaign.campaign_id)) : fix(top))}>
                {fixing === top.page_id ? t("sources.page.fixing") : t("sources.fixTop", { host: hostOf(top.url) })}
              </button>
            )}
            {check.data_origin === "synthetic" ? <span className="chip chip-practice">{t("app.chip.practice")}</span> : <span className="chip">{check.provider_label}</span>}
          </>
        )
      }
    >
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
      {!data && map.status === "loading" && <PageLoading words={t("sources.loading")} />}
      {answers.status === "error" && (
        <p className="alert alert-error" role="alert">
          {t("sources.replay.loadError")}
        </p>
      )}
      {check && data && (
        <CheckView key={check.check_id} check={check} checks={data.checks} onCheck={(id) => setParam("check", id)}>
          {pages.map((page) => (
            <SourcePageCard
              key={page.page_id}
              page={page}
              entities={check.entities}
              open={open === page.page_id}
              onToggle={() => setParam("page", open === page.page_id ? null : page.page_id)}
              campaign={page.recommendation_id ? campaignOf.get(page.recommendation_id) : undefined}
              fixing={fixing}
              onFix={() => fix(page)}
              brandKey={brandKey}
            >
              {open === page.page_id && all.length > 0 && <Said brandKey={brandKey} answers={answersFor(all, page)} practice={check.data_origin === "synthetic"} page={page.page_id} />}
            </SourcePageCard>
          ))}
        </CheckView>
      )}
      {data && !check && <Example />}
      {data && services.status === "ready" && <SourceCheckPanel brandKey={brandKey} services={services.data} questionCount={data.question_count} hasCheck={!!check} onDone={onDone} />}
      <p className="small muted">{t("sources.foot.separate")}</p>
    </ModuleShell>
  );
}

/** The pages, most used first, and what to know before trusting them. */
function CheckView({ check, checks, onCheck, children }: { check: SourceCheck; checks: SourceMapResponse["checks"]; onCheck: (id: string) => void; children: React.ReactNode }) {
  const t = useT();
  const fmt = useFormat();
  const practice = check.data_origin === "synthetic";
  const { counts } = check;
  return (
    <>
      {check.pages.length > 0 && (
        <section className="panel">
          <p>{t("sources.pages.hint")}</p>
          <ol className="standing">{children}</ol>
        </section>
      )}
      <div className="panel">
        {checks.length > 1 ? (
          <CheckChooser
            label={t("sources.check.choose")}
            value={check.check_id}
            checks={checks.map((c) => ({ ...c, name: c.data_origin === "synthetic" ? t("app.chip.practice") : c.provider_label }))}
            onChange={onCheck}
          />
        ) : (
          <p className="small">{t("sources.check.when", { date: fmt.date(check.created_at) })}</p>
        )}
        <ul className="caveats">
          {practice && <li>{t("sources.note.practice")}</li>}
          {!check.provider_tested && <li>{t("sources.note.untested", { service: check.provider_label })}</li>}
          {check.status === "partial" && <li>{t("sources.note.partial", { done: fmt.number(counts.questions_answered), total: fmt.number(counts.questions_asked) })}</li>}
          {counts.answers_with_unmapped_marks > 0 && <li>{t.n("sources.note.unmapped", counts.answers_with_unmapped_marks, { total: fmt.number(counts.answers) })}</li>}
          {!practice && <li>{t("sources.foot.api")}</li>}
        </ul>
        <Details>
          <p className="small muted">{check.model_versions.join(", ")}</p>
        </Details>
      </div>
    </>
  );
}

function Said({ brandKey, answers, practice, page }: { brandKey: string; answers: SourceAnswer[]; practice: boolean; page: string }) {
  const t = useT();
  const facts = useAsync(() => getFacts(brandKey), [brandKey]);
  return (
    <>
      <h3>{t("sources.answers")}</h3>
      <TopN
        items={answers}
        n={TOP_ANSWERS}
        render={(a) => <AnswerReplay key={a.observation_id} answer={a} facts={facts.status === "ready" ? facts.data : null} practice={practice} selectedPage={page} />}
      />
    </>
  );
}

/** Before the first check: two made-up rows, labelled as such. */
function Example() {
  const t = useT();
  const rows = [
    { name: t("sources.example.guide"), count: 9, whose: "rival", status: t("sources.status.gap") },
    { name: t("sources.example.blog"), count: 4, whose: "you", status: t("sources.status.names_you") },
  ];
  return (
    <figure className="source-example paper-umber">
      <figcaption>
        <span className="chip chip-practice">{t("sources.example")}</span>
      </figcaption>
      <ul className="standing">
        {rows.map((r) => (
          <li key={r.name} className="stand is-page" data-whose={r.whose} style={{ "--share": `${(100 * r.count) / 12}%` } as CSSProperties}>
            <b className="num">{r.count}</b>
            <span>
              {r.name}
              <small>{r.status}</small>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
