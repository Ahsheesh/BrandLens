import { Link } from "react-router-dom";
import type { Campaign, SourcePage } from "../../api/types";
import { T, useFormat, useT } from "../../i18n";
import { campaignHref } from "../campaign/CampaignIndex";
import { useListFormat } from "../dashboard/helpers";
import { planHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { hostOf, isLinkable } from "./sourceModel";

const BADGE: Record<SourcePage["status"], string> = {
  gap: "badge-warn",
  names_you: "badge-ok",
  seen_once: "badge-muted",
  rival_page: "badge-muted",
  names_nobody: "badge-muted",
  partly_read: "badge-muted",
  unread: "badge-muted",
};

/** One cited page: how much AI answers use it, who it names, and the way to act on it. */
export function SourcePageCard({
  page,
  position,
  entities,
  selected,
  onSelect,
  campaign,
  fixing,
  onFix,
  brandKey,
  controlsId,
}: {
  page: SourcePage;
  position: number;
  entities: Record<string, string>;
  selected: boolean;
  onSelect: () => void;
  campaign: Campaign | undefined;
  /** Which page's fix is being started, if any. */
  fixing: string | null;
  onFix: () => void;
  brandKey: string;
  controlsId: string;
}) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const title = page.title || hostOf(page.url);
  const [low, high] = page.ci95;
  const rivals = list(page.competitor_ids.map((id) => entities[id] ?? id));

  return (
    <li className={`card source-page${selected ? " is-selected" : ""}`}>
      <div className="source-page-head">
        <span className="source-place" aria-hidden="true">
          {fmt.number(position)}
        </span>
        <div className="source-page-title">
          <h3>
            {isLinkable(page.url) ? (
              <a href={page.url} target="_blank" rel="noopener noreferrer nofollow">
                {title}
              </a>
            ) : (
              title
            )}
          </h3>
          <p className="muted small">{hostOf(page.url)}</p>
        </div>
        <span className={`badge ${BADGE[page.status]}`}>{t(`sources.status.${page.status}`)}</span>
      </div>

      <div className="source-range" aria-hidden="true">
        <span className="source-range-band" style={{ left: `${low * 100}%`, width: `${(high - low) * 100}%` }} />
        <span className="source-range-dot" style={{ left: `${page.influence * 100}%` }} />
      </div>
      <p>
        <T k="sources.page.cited" vars={{ k: fmt.number(page.questions_cited), n: fmt.number(page.question_count) }} />{" "}
        <span className="muted">
          {t("sources.page.influence", { share: fmt.percent(page.influence), low: fmt.percent(low), high: fmt.percent(high) })}{" "}
          {page.best_place === page.worst_place
            ? t("sources.page.place", { place: fmt.number(page.best_place) })
            : t("sources.page.places", { best: fmt.number(page.best_place), worst: fmt.number(page.worst_place) })}
        </span>
      </p>

      {page.read_status === "ok" ? (
        <>
          {rivals && <p>{t(page.names_brand ? "sources.page.namesYouAnd" : "sources.page.names", { rivals })}</p>}
          {page.status !== "gap" && page.status !== "names_you" && page.status !== "unread" && <p className="muted">{t(`sources.why.${page.status}`)}</p>}
          {page.excerpt && (
            <blockquote className="truth-quote">
              “{page.excerpt}”
            </blockquote>
          )}
        </>
      ) : (
        <p className="muted">{t(`sources.read.${page.read_status}`)}</p>
      )}

      <div className="source-page-actions">
        {campaign ? (
          <Link to={campaignHref(brandKey, campaign.campaign_id)} className="btn btn-primary btn-small">
            {t("sources.page.openFix")}
          </Link>
        ) : (
          page.recommendation_id && (
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={fixing !== null}
              aria-busy={fixing === page.page_id || undefined}
              aria-label={t("sources.page.fixAria", { page: title })}
              onClick={onFix}
            >
              {t(fixing === page.page_id ? "sources.page.fixing" : "sources.page.fix")}
            </button>
          )
        )}
        {page.recommendation_id && (
          <TransitionLink to={planHref(brandKey, "web", page.recommendation_id)} className="link-quiet" aria-label={t("experiments.testAria", { title })}>
            {t("experiments.test")}
          </TransitionLink>
        )}
        <button type="button" className="link-quiet" aria-pressed={selected} aria-controls={controlsId} onClick={onSelect}>
          {selected ? t("sources.page.showAll") : t.n("sources.page.seeAnswers", page.observation_ids.length)}
        </button>
      </div>
    </li>
  );
}
