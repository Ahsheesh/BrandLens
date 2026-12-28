import { ExternalLink } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Campaign, SourcePage } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { campaignHref } from "../campaign/CampaignIndex";
import { useListFormat } from "../dashboard/helpers";
import { planHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { whose } from "./RootsWall";
import { hostOf, isLinkable } from "./sourceModel";

/** One page AI reads: how many of your questions use it, who it names, and what to do about it. */
export function SourcePageCard({
  page,
  entities,
  open,
  onToggle,
  campaign,
  fixing,
  onFix,
  brandKey,
  children,
}: {
  page: SourcePage;
  entities: Record<string, string>;
  open: boolean;
  onToggle: () => void;
  campaign: Campaign | undefined;
  /** Which page's fix is being started, if any. */
  fixing: string | null;
  onFix: () => void;
  brandKey: string;
  /** The answers that use this page, shown when it is open. */
  children: ReactNode;
}) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const title = page.title || hostOf(page.url);
  const [low, high] = page.ci95;
  const rivals = list(page.competitor_ids.map((id) => entities[id] ?? id));
  const bodyId = `page-${page.page_id}`;

  return (
    <li>
      <button type="button" className="stand is-page" data-whose={whose(page)} style={{ "--share": `${(100 * page.questions_cited) / Math.max(1, page.question_count)}%` } as CSSProperties} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <b className="num" aria-label={t("sources.page.behind", { k: fmt.number(page.questions_cited), n: fmt.number(page.question_count) })}>
          {fmt.number(page.questions_cited)}
        </b>
        <span>
          {title}
          <small>{t(`sources.status.${page.status}`)}</small>
        </span>
        <span className="disclosure-mark" data-open={open} aria-hidden="true" />
      </button>

      {open && (
        <div id={bodyId} className="source-body">
          <p>{t("sources.page.behind", { k: fmt.number(page.questions_cited), n: fmt.number(page.question_count) })}. {t("sources.page.influence", { share: fmt.percent(page.influence), low: fmt.percent(low), high: fmt.percent(high) })}</p>
          {page.read_status === "ok" ? (
            <>
              {rivals && <p className="source-names">{t(page.names_brand ? "sources.page.namesYouAnd" : "sources.page.names", { rivals })}</p>}
              {page.status !== "gap" && page.status !== "names_you" && page.status !== "unread" && <p>{t(`sources.why.${page.status}`)}</p>}
              {page.excerpt && <blockquote>“{page.excerpt}”</blockquote>}
            </>
          ) : (
            <p>{t(`sources.read.${page.read_status}`)}</p>
          )}
          <Details>
            <p className="small muted">
              {page.best_place === page.worst_place
                ? t("sources.page.place", { place: fmt.number(page.best_place) })
                : t("sources.page.places", { best: fmt.number(page.best_place), worst: fmt.number(page.worst_place) })}
            </p>
          </Details>

          <div className="check-buttons">
            {campaign ? (
              <Link to={campaignHref(brandKey, campaign.campaign_id)} className="btn btn-primary">
                {t("sources.page.openFix")}
              </Link>
            ) : (
              page.recommendation_id && (
                <button type="button" className="btn btn-primary" disabled={fixing !== null} aria-label={t("sources.page.fixAria", { page: title })} onClick={onFix}>
                  {t(fixing === page.page_id ? "sources.page.fixing" : "sources.page.fix")}
                </button>
              )
            )}
            {page.recommendation_id && (
              <TransitionLink to={planHref(brandKey, "web", page.recommendation_id)} className="btn btn-secondary" aria-label={t("experiments.testAria", { title })}>
                {t("experiments.test")}
              </TransitionLink>
            )}
            {isLinkable(page.url) && (
              <a className="btn btn-ghost" href={page.url} target="_blank" rel="noopener noreferrer nofollow">
                {t("sources.page.open", { host: hostOf(page.url) })}
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            )}
          </div>
          {!isLinkable(page.url) && <p className="small muted">{hostOf(page.url)}</p>}
          {children}
        </div>
      )}
    </li>
  );
}
