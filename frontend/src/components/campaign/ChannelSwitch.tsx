// The switch on each post: does it go there, and what exactly will happen. An app that isn't connected is
// never quietly turned into a download: it asks "Connect" or "I'll post it myself".
import { Download } from "lucide-react";
import { useId } from "react";
import { Link } from "react-router-dom";
import { mediaUrl } from "../../api/client";
import type { Asset } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { appName } from "./appName";
import { composePost } from "./campaignModel";
import type { Destination, DestinationBlock, RowState } from "./studioFlow";
import { CopyButton } from "./WebsiteText";

const BLOCK: Record<DestinationBlock, MessageKey> = {
  disabled: "board.campaign.block.disabled",
  no_variant: "board.campaign.block.no_variant",
  variant_off: "board.campaign.where.off",
  has_issues: "board.campaign.block.has_issues",
  no_quota: "board.campaign.block.no_quota",
};

export function ChannelSwitch({
  dest,
  on,
  state,
  asset,
  connectHref,
  locked,
  onSwitch,
  onExportInstead,
}: {
  dest: Destination;
  on: boolean;
  state: RowState;
  /** The picture this post carries, for "I'll post it myself". */
  asset: Asset | null;
  connectHref: string;
  locked: boolean;
  onSwitch: (on: boolean) => void;
  onExportInstead: (exportIt: boolean) => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const nameId = useId();
  const lineId = useId();
  const name = appName(dest.channel, t);
  // Off and blocked for a reason the switch itself can't lift.
  const stuck = dest.block === "disabled" || dest.block === "no_quota";

  let line: string;
  if (stuck && dest.block) line = t(BLOCK[dest.block]);
  else if (!on) line = dest.kind === "unconnected" ? t("board.campaign.where.offUnconnected", { channel: name }) : t("board.campaign.where.off");
  else if (dest.block === "has_issues") line = t("board.campaign.block.has_issues");
  else if (dest.kind === "post") line = dest.account ? t("board.campaign.where.post", { name: dest.account }) : t("board.campaign.where.postChannel", { channel: name });
  else if (dest.kind === "share") line = t("board.campaign.where.share");
  else if (dest.kind === "download") line = t("board.campaign.where.download");
  else if (dest.kind === "simulate") line = t("board.campaign.where.simulate");
  else if (state === "export") line = t("board.campaign.where.exportLine");
  else line = t("board.campaign.where.notConnected", { channel: name });

  return (
    <section className="panel" aria-labelledby={nameId}>
      <div className="switch-row">
        <span>
          <h2 id={nameId}>{t("board.campaign.editor.on", { channel: name })}</h2>
          <span id={lineId} role="status">
            {line}
            {on && dest.kind === "post" && !dest.block && dest.status.quota_remaining != null && <> {t("board.campaign.where.quota", { n: fmt.number(dest.status.quota_remaining) })}</>}
          </span>
        </span>
        <button type="button" role="switch" className="switch" aria-checked={on && !stuck} disabled={stuck || locked} aria-labelledby={nameId} aria-describedby={lineId} onClick={() => onSwitch(!on)} />
      </div>
      {state === "connect" && (
        <div className="check-buttons">
          <Link to={connectHref} className="btn btn-primary">
            {t("board.campaign.where.connect", { channel: name })}
          </Link>
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={() => onExportInstead(true)}>
            {t("board.campaign.where.exportInstead")}
          </button>
        </div>
      )}
      {state === "export" && dest.variant && (
        <div className="check-buttons">
          <CopyButton text={composePost(dest.variant)} label={t("board.campaign.web.copy")} />
          {asset && (
            <a className="btn btn-secondary" href={mediaUrl(asset.path, asset.created_at)} download>
              <Download size={18} aria-hidden="true" />
              {t("board.campaign.where.getPicture")}
            </a>
          )}
          <button type="button" className="btn btn-ghost" disabled={locked} onClick={() => onExportInstead(false)}>
            {t("board.campaign.where.connectInstead")}
          </button>
        </div>
      )}
    </section>
  );
}
