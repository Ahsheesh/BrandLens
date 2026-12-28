import { mediaUrl } from "../../api/client";
import type { PreflightPlan } from "../../api/client";
import type { Asset, ChannelId } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { ChannelIcon } from "../accounts/ChannelIcon";
import { EmptyState } from "../EmptyState";
import { appName } from "./appName";
import { BLOCK_LINE } from "./blockLine";
import { assetForVariant, charCount, composePost } from "./campaignModel";
import { blockReason, planState } from "./studioFlow";
import type { DestinationKind, Sendable } from "./studioFlow";

export type SendState = "waiting" | "working" | "done" | "failed" | "skipped";

const EFFECT: Record<DestinationKind, MessageKey> = {
  post: "board.campaign.effect.post",
  unconnected: "board.campaign.effect.unconnected",
  simulate: "board.campaign.effect.simulate",
  share: "board.campaign.effect.share",
  download: "board.campaign.effect.download",
  off: "board.campaign.effect.off",
};

const STATE_LABEL: Record<SendState, MessageKey> = {
  waiting: "board.campaign.progress.waiting",
  working: "board.campaign.progress.working",
  done: "board.campaign.progress.done",
  failed: "board.campaign.progress.failed",
  skipped: "board.campaign.progress.skipped",
};

const TONE: Partial<Record<SendState, string>> = { done: "ok", failed: "err" };

/** Exactly what goes where when the button is held; while it runs, each place shows its own progress. */
export function PublishStep({
  sends,
  assets,
  progress,
  plans,
}: {
  sends: Sendable[];
  assets: Asset[];
  progress: Partial<Record<ChannelId, SendState>>;
  /** The server's dry run per channel (null: not loaded, or an older backend). */
  plans: Map<ChannelId, PreflightPlan> | null;
}) {
  const t = useT();
  const fmt = useFormat();
  if (sends.length === 0) return <EmptyState compact as="p" title={t("board.campaign.publish.nothing")} />;
  return (
    <ol className="lines">
      {sends.map((d) => {
        const state = progress[d.channel];
        const plan = plans?.get(d.channel);
        const ps = planState(plan);
        const name = appName(d.channel, t);
        const effect = d.kind === "post" && d.account ? t("board.campaign.where.post", { name: d.account }) : t(EFFECT[d.kind], { channel: name });
        const asset = assetForVariant(assets, d.variant);
        const post = composePost(d.variant);
        return (
          <li key={d.channel} className="send" data-state={state} data-plan={ps ?? undefined}>
            {asset ? <img src={mediaUrl(asset.path, asset.created_at)} alt={d.variant.alt_text ?? ""} /> : <span className="send-icon"><ChannelIcon channel={d.channel} size={26} /></span>}
            <div>
              <h2>{name}</h2>
              <p>{ps === "blocked" ? t("board.campaign.publish.wontSend") : effect}</p>
              {ps === "blocked" && plan?.detail && <p className="field-error">{t(BLOCK_LINE[blockReason(plan.detail)], { channel: name })}</p>}
              <p className="send-words">{post}</p>
              <Details>
                <p className="small muted">
                  {t(asset ? "board.campaign.where.withImage" : "board.campaign.where.noImage")} · {t("board.campaign.where.chars", { n: fmt.number(charCount(d.channel, post)) })}
                  {plan?.detail && <> · {plan.detail}</>}
                </p>
              </Details>
            </div>
            {state && (
              <span className="chip" data-tone={TONE[state]} role="status">
                {t(STATE_LABEL[state])}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
