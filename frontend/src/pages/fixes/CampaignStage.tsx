// What autopilot has written, and the last steps: read it, say yes, send it.
import { Check, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { approveCampaign, campaignExportUrl, listAccounts, listBrandChannels, mediaUrl, publishCampaign } from "../../api/client";
import type { Campaign, ChannelId } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { BlankLetter } from "../../components/campaign/BlankLetter";
import { HoldButton } from "../../components/campaign/HoldButton";
import { PlatformPreview } from "../../components/campaign/Previews";
import { assetForVariant, blockingIssues, channelName, latestEventByChannel, TOKENLESS_CHANNELS } from "../../components/campaign/campaignModel";
import { generationStage, planDestinations } from "../../components/campaign/studioFlow";
import { useAdminGate } from "../../components/campaign/useAdminGate";
import { useCampaign } from "../../components/campaign/useCampaign";
import { campaignHref } from "../../components/campaign/CampaignIndex";
import { TransitionLink } from "../../components/module/transition";
import { toast } from "../../components/Toaster";
import { useT } from "../../i18n";
import { useListFormat } from "../../components/dashboard/helpers";
import { brandPath } from "../../shell/paths";
import { draftTabs, stageOf, whatsappLink, wordsOf } from "./move";
import type { DraftTab } from "./move";

interface StageProps {
  brandKey: string;
  brandName: string;
  campaignId: string;
  onCampaign: (c: Campaign) => void;
  onRetry: () => void;
  retrying: boolean;
  onDone: () => void;
  onSkip: () => void;
}

export function CampaignStage(p: StageProps) {
  const t = useT();
  const { campaign, job, error, setCampaign, reload } = useCampaign(p.brandKey, p.campaignId);
  const { onCampaign } = p;

  useEffect(() => {
    if (campaign) onCampaign(campaign);
  }, [campaign, onCampaign]);

  if (!campaign)
    return error ? (
      <div className="job" role="alert">
        <p>{t("fixes.loadError")}</p>
        <button type="button" className="btn btn-secondary btn-big" onClick={() => void reload()}>
          {t("fixes.again")}
        </button>
      </div>
    ) : (
      <Writing label={t("fixes.stage.queued")} />
    );

  const stage = stageOf(campaign);
  if (stage === "drafting") {
    const g = generationStage(job);
    return <Writing label={g.stage === "images" && g.images ? t("fixes.stage.imagesCount", { n: g.image ?? 1, total: g.images }) : t(`fixes.stage.${g.stage}`)} />;
  }
  if (stage === "failed")
    return (
      <div className="job" role="alert">
        <p>{t("fixes.failed")}</p>
        <div className="check-buttons">
          <button type="button" className="btn btn-primary" onClick={p.onRetry} disabled={p.retrying}>
            {t("fixes.again")}
          </button>
          <button type="button" className="btn btn-ghost" onClick={p.onSkip}>
            {t("fixes.skip")}
          </button>
        </div>
      </div>
    );

  return <Draft {...p} campaign={campaign} setCampaign={setCampaign} />;
}

/** The page writing itself while the server does. */
function Writing({ label }: { label: string }) {
  const t = useT();
  return (
    <div className="paper-block" role="status">
      <BlankLetter />
      <p className="job-writing">{label}</p>
      <p className="small">{t("fixes.writingNote")}</p>
    </div>
  );
}

function Draft(p: StageProps & { campaign: Campaign; setCampaign: (c: Campaign) => void }) {
  const { campaign, brandKey } = p;
  const t = useT();
  const list = useListFormat();
  const tabs = draftTabs(campaign);
  const [picked, setPicked] = useState<string | null>(null);
  const tab: DraftTab | undefined = tabs.find((x) => x.id === picked) ?? tabs[0];
  const channels = useAsync(() => Promise.all([listBrandChannels(brandKey), listAccounts(brandKey).catch(() => [])]), [brandKey]);
  const statuses = channels.status === "ready" ? channels.data[0] : [];
  const accounts = channels.status === "ready" ? channels.data[1] : [];
  const { runAdmin, dialog } = useAdminGate();
  const [busy, setBusy] = useState(false);

  const stage = stageOf(campaign);
  const problems = blockingIssues(campaign.variants).length;
  const post = planDestinations(campaign, statuses, accounts).filter((d) => d.kind === "post" && !d.block);
  const postNames = list(post.map((d) => channelName(d.channel, statuses)));

  const run = async <T,>(fn: (token: string) => Promise<T>, then: (out: T) => void, opts?: { promptFirst?: boolean }) => {
    setBusy(true);
    try {
      const out = await runAdmin(fn, opts);
      if (out !== null) then(out);
    } catch {
      toast(t("fixes.actionFailed"));
    } finally {
      setBusy(false);
    }
  };
  const approve = () => run((token) => approveCampaign(brandKey, campaign.campaign_id, token), p.setCampaign);
  const publish = () => {
    const ids: ChannelId[] = post.map((d) => d.channel);
    void run((token) => publishCampaign(brandKey, campaign.campaign_id, ids, token), p.setCampaign, {
      promptFirst: ids.some((id) => !TOKENLESS_CHANNELS.includes(id)),
    });
  };
  const copy = () => {
    if (!tab) return;
    navigator.clipboard.writeText(wordsOf(tab)).then(
      () => toast(t("fixes.copied")),
      () => toast(t("fixes.copyFailed")),
    );
  };
  const studio = campaignHref(brandKey, campaign.campaign_id);
  const tabName = (x: DraftTab) => (x.kind === "post" ? channelName(x.id, statuses) : t(`board.campaign.kind.${x.deliverable.kind}`));

  if (stage === "sent") {
    const results = [...latestEventByChannel(campaign.events).values()];
    return (
      <div className="job job-sent" role="status">
        <h2>{t("fixes.sentTitle")}</h2>
        <ul className="rows">
          {results.map((e) => {
            const bad = e.outcome === "failed" || e.outcome === "blocked";
            return (
              <li key={e.channel} className="row">
                <span>{channelName(e.channel, statuses)}</span>
                <span className="chip" data-tone={bad ? "err" : "ok"}>
                  {t(e.outcome === "published" ? "fixes.result.posted" : bad ? "fixes.result.failed" : "fixes.result.ready")}
                </span>
              </li>
            );
          })}
        </ul>
        <p>{t("fixes.wait")}</p>
        <div className="check-buttons">
          <button type="button" className="btn btn-primary btn-big" onClick={p.onDone}>
            {t("fixes.next")}
          </button>
          <TransitionLink to={studio} className="btn btn-ghost btn-big">
            {t("fixes.details")}
          </TransitionLink>
        </div>
      </div>
    );
  }

  const blocked = tab?.kind === "post" && blockingIssues([tab.variant]).length > 0;
  const asset = tab?.kind === "post" ? assetForVariant(campaign.assets, tab.variant) : null;

  return (
    <>
      <div className="paper-block">
        {tabs.length > 1 && (
          <div className="pick" role="group" aria-label={t("fixes.where")}>
            {tabs.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === tab?.id} onClick={() => setPicked(x.id)}>
                {tabName(x)}
              </button>
            ))}
          </div>
        )}
        {tab && (
          <div key={tab.id} className={`laid${tab.kind === "post" ? "" : " letter"}`} role="group" aria-label={p.brandName} tabIndex={0}>
            {tab.kind === "post" ? (
              <PlatformPreview variant={tab.variant} asset={asset} assets={campaign.assets} brandName={p.brandName} handle={brandKey.replace(/[^a-z0-9_]/gi, "").toLowerCase()} />
            ) : (
              <>
                <h3>{tab.deliverable.title}</h3>
                <p>{wordsOf(tab)}</p>
              </>
            )}
          </div>
        )}
      </div>

      <p className="job-checked" data-bad={problems > 0 || undefined}>
        {problems ? <TriangleAlert size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
        {problems ? t.n("fixes.problems", problems) : t("fixes.checked")}
      </p>

      <div className="check-buttons">
        {tab?.kind === "message" ? (
          <>
            <button type="button" className="btn btn-primary btn-big" onClick={copy}>
              {t("fixes.copy")}
            </button>
            <a className="btn btn-secondary btn-big" href={whatsappLink(wordsOf(tab))} target="_blank" rel="noreferrer">
              {t("fixes.whatsapp")}
            </a>
            <button type="button" className="btn btn-ghost btn-big" onClick={p.onDone}>
              {t("fixes.sentIt")}
            </button>
          </>
        ) : problems ? (
          <TransitionLink to={studio} className="btn btn-primary btn-big">
            {t("fixes.fixWords")}
          </TransitionLink>
        ) : stage === "review" ? (
          <>
            <button type="button" className="btn btn-primary btn-big" onClick={approve} disabled={busy} aria-busy={busy || undefined}>
              {t("fixes.approve")}
            </button>
            <TransitionLink to={studio} className="btn btn-secondary btn-big">
              {t("fixes.change")}
            </TransitionLink>
          </>
        ) : post.length ? (
          <HoldButton className="btn btn-primary btn-big" onConfirm={publish} busy={busy} hint={t("fixes.holdHint")} again={t("fixes.holdAgain")}>
            {t("fixes.hold", { channels: postNames })}
          </HoldButton>
        ) : (
          <>
            <button type="button" className="btn btn-primary btn-big" onClick={copy} disabled={blocked}>
              {t("fixes.copy")}
            </button>
            {asset && (
              <a className="btn btn-secondary btn-big" href={mediaUrl(asset.path, asset.created_at)} download>
                {t("fixes.picture")}
              </a>
            )}
            {tab?.id === "whatsapp" && (
              <a className="btn btn-secondary btn-big" href={whatsappLink(wordsOf(tab))} target="_blank" rel="noreferrer">
                {t("fixes.whatsapp")}
              </a>
            )}
            <button type="button" className="btn btn-ghost btn-big" onClick={p.onDone}>
              {t("fixes.postedIt")}
            </button>
          </>
        )}
      </div>

      <div className="job-links">
        {tab?.kind === "post" && stage === "approved" && !post.length && (
          <TransitionLink className="link-quiet" to={`${brandPath(brandKey, "details")}#accounts`}>
            {t("fixes.connect")}
          </TransitionLink>
        )}
        <a className="link-quiet" href={campaignExportUrl(brandKey, campaign.campaign_id)} download>
          {t("fixes.pack")}
        </a>
        <TransitionLink className="link-quiet" to={studio}>
          {t("fixes.details")}
        </TransitionLink>
        <button type="button" className="link-quiet" onClick={p.onSkip}>
          {t("fixes.skip")}
        </button>
      </div>
      {dialog}
    </>
  );
}
