import { ArrowUpRight, Download } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { campaignExportUrl } from "../../api/client";
import { CHANNEL_IDS } from "../../api/types";
import type { ChannelId, DistributionEvent } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { brandPath } from "../../shell/paths";
import { ChannelIcon } from "../accounts/ChannelIcon";
import { EmptyState } from "../EmptyState";
import { Fold } from "../ui/Fold";
import { appName } from "./appName";
import { latestEventByChannel } from "./campaignModel";
import { PublishLog } from "./PublishLog";
import { BLOCK_LINE } from "./blockLine";
import { blockReason, canRetry, eventNote, resultKind } from "./studioFlow";
import type { ResultKind } from "./studioFlow";

const KIND_LABEL: Record<ResultKind, MessageKey> = {
  posted: "board.campaign.result.kind.posted",
  practice: "board.campaign.result.kind.practice",
  whatsapp: "board.campaign.result.kind.whatsapp",
  exported: "board.campaign.result.kind.exported",
  unconnected: "board.campaign.result.kind.unconnected",
  failed: "board.campaign.result.kind.failed",
  blocked: "board.campaign.result.kind.blocked",
};

/**
 * The newest try per place, saying exactly what happened (with the link, or why not and a retry), the
 * download, the honest next step, and every attempt (AC-10) folded away.
 */
export function ResultsStep({
  events,
  brandKey,
  campaignId,
  connectHref,
  busy,
  onRetry,
  onMore,
}: {
  events: DistributionEvent[];
  brandKey: string;
  campaignId: string;
  connectHref: string;
  busy: boolean;
  onRetry: (channel: ChannelId) => void;
  /** Back to the switches, to send it somewhere else. */
  onMore: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  // WhatsApp can't be posted to: the user opens it and taps send. Remember that they opened it.
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const latest = latestEventByChannel(events);
  const rows = CHANNEL_IDS.map((ch) => latest.get(ch)).filter((e): e is DistributionEvent => !!e);

  return (
    <>
      {rows.length === 0 ? (
        <EmptyState compact as="p" title={t("board.campaign.results.none")} />
      ) : (
        <ul className="lines">
          {rows.map((e) => {
            const kind = resultKind(e);
            // Only a real web link is offered (the practice run returns a sandbox:// id, not a page).
            const href = e.external_url && /^https?:\/\//i.test(e.external_url) ? e.external_url : null;
            const name = appName(e.channel, t);
            const waOpened = kind === "whatsapp" && opened.has(e.event_id);
            const reason = kind === "blocked" ? blockReason(e.error) : null;
            const bad = kind === "failed" || kind === "blocked";
            let line: string;
            if (kind === "posted") line = href ? t("board.campaign.result.line.posted", { channel: name }) : t("board.campaign.result.line.postedNoLink");
            else if (kind === "whatsapp") line = waOpened ? t("board.campaign.result.line.whatsappOpened") : t("board.campaign.result.line.whatsapp");
            else if (kind === "unconnected") line = t("board.campaign.result.line.unconnected", { channel: name });
            else if (kind === "failed") line = t("board.campaign.result.line.refused", { channel: name });
            else if (reason) line = t(BLOCK_LINE[reason], { channel: name });
            else line = t(kind === "practice" ? "board.campaign.result.line.practice" : "board.campaign.result.line.exported");
            return (
              <li key={e.channel} className="send">
                <span className="send-icon">
                  <ChannelIcon channel={e.channel} size={26} />
                </span>
                <div>
                  <h2>{name}</h2>
                  <p role={bad ? "alert" : undefined}>{line}</p>
                  <Details>
                    {e.error && (kind === "failed" || reason === "other") && <p className="small">{t("board.campaign.result.why", { error: e.error })}</p>}
                    {kind !== "unconnected" && kind !== "whatsapp" && eventNote(e) && eventNote(e) !== e.error && <p className="small">{eventNote(e)}</p>}
                    <p className="small muted">
                      <time dateTime={e.at}>{fmt.relativeTime(e.at) || e.at}</time>
                    </p>
                  </Details>
                  <div className="check-buttons">
                  {href && (
                    <a
                      className={`btn ${e.channel === "whatsapp" && !waOpened ? "btn-primary" : "btn-secondary"}`}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => e.channel === "whatsapp" && setOpened((s) => new Set(s).add(e.event_id))}
                    >
                      {e.channel === "whatsapp" ? t("board.campaign.result.openWa") : t("board.campaign.result.view")}
                      <ArrowUpRight size={18} aria-hidden="true" />
                    </a>
                  )}
                  {(kind === "unconnected" || reason === "not_connected") && (
                    <Link to={connectHref} className="btn btn-secondary">
                      {t("board.campaign.result.connect", { channel: name })}
                    </Link>
                  )}
                  {canRetry(e) && (
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onRetry(e.channel)}>
                      {reason === "token_missing" ? t("board.campaign.result.retryToken") : t("board.campaign.result.retry")}
                    </button>
                  )}
                  </div>
                </div>
                <span className="chip" data-tone={bad ? "err" : kind === "posted" ? "ok" : undefined}>
                  {t(waOpened ? "board.campaign.result.kind.whatsappOpened" : KIND_LABEL[kind])}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <section className="panel">
        <h2>{t("board.campaign.results.next")}</h2>
        <p>{t("board.campaign.results.nextBody")}</p>
        <div className="check-buttons">
          <Link to={brandPath(brandKey, "fixes")} className="btn btn-primary btn-big">
            {t("board.campaign.bar.done")}
          </Link>
          <button type="button" className="btn btn-secondary btn-big" onClick={onMore}>
            {t("board.campaign.bar.postMore")}
          </button>
          <a className="link-quiet" href={campaignExportUrl(brandKey, campaignId)} download>
            <Download size={18} aria-hidden="true" />
            {t("board.campaign.results.download")}
          </a>
        </div>
      </section>
      <Fold title={t("board.campaign.log.title")}>
        <PublishLog events={events} />
      </Fold>
    </>
  );
}
