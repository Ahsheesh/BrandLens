import type { DistributionEvent } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { appName } from "./appName";
import { OUTCOME_LABEL, eventsNewestFirst } from "./campaignModel";

/** AC-10: every try, whether it went or not, newest first: where, what came of it, when, the post's link and the error. */
export function PublishLog({ events }: { events: DistributionEvent[] }) {
  const t = useT();
  const fmt = useFormat();
  const list = eventsNewestFirst(events);
  if (list.length === 0) return <p>{t("board.campaign.log.empty")}</p>;
  return (
    <>
      <p>{t("board.campaign.log.intro")}</p>
      <ol className="lines">
        {list.map((e) => (
          <li key={e.event_id} className="try">
            <b>{appName(e.channel, t)}</b>
            <span>{e.channel === "sandbox" && e.outcome === "published" ? t("board.campaign.result.kind.practice") : OUTCOME_LABEL[e.outcome] ? t(OUTCOME_LABEL[e.outcome]) : e.outcome}</span>
            <time className="small muted" dateTime={e.at} title={e.at}>
              {fmt.relativeTime(e.at) || e.at}
            </time>
            {e.external_url && /^https?:\/\//i.test(e.external_url) && (
              <a href={e.external_url} target="_blank" rel="noreferrer">
                {t(e.channel === "whatsapp" ? "board.campaign.log.openWa" : "board.campaign.log.open")}
              </a>
            )}
            {e.error && (
              <Details>
                <span className="small" lang="en">
                  {e.error}
                </span>
              </Details>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}
