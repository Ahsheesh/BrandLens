import { ArrowRight } from "lucide-react";
import type { Campaign } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { campaignHref } from "../campaign/CampaignIndex";
import { channelName, statusView } from "../campaign/campaignModel";
import { useListFormat } from "../dashboard/helpers";
import { TransitionLink } from "../module/transition";

/** Every post written for this business, newest first, so a draft is never lost. */
export function CampaignsStrip({ brandKey, campaigns }: { brandKey: string; campaigns: Campaign[] | null }) {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  if (!campaigns?.length) return null;
  return (
    <section className="panel" aria-labelledby="posts-title">
      <h2 id="posts-title">{t("board.campaigns.title")}</h2>
      <ul className="rows">
        {[...campaigns]
          .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
          .map((c) => {
            const status = statusView(c.status);
            const on = c.variants.filter((v) => v.enabled && v.channel !== "sandbox" && v.channel !== "export").map((v) => channelName(v.channel));
            return (
              <li key={c.campaign_id}>
                <TransitionLink to={campaignHref(brandKey, c.campaign_id)} className="row post-row">
                  <span>
                    {c.headline || c.action}
                    <small>
                      {on.length ? list(on) : t("board.campaigns.noChannels")} · <time dateTime={c.updated_at}>{t("board.campaigns.updated", { when: fmt.relativeTime(c.updated_at) || fmt.date(c.updated_at) })}</time>
                    </small>
                  </span>
                  <span className="chip" data-tone={status.tone}>
                    {t(status.key)}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </TransitionLink>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
