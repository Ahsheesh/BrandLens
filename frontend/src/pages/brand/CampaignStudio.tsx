// Studio: a fix's ready-made posts. The one you're on lies on the wall, and the sheet holds its switch, its words and its
// picture. Then press and hold to send. ?step= keeps the old addresses: review and where are the posts, publish is the
// list of what will happen, results is what did.
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ApiError,
  approveCampaign,
  createCampaign,
  deleteCampaign,
  listAccounts,
  listBrandChannels,
  patchVariant,
  preflightCampaign,
  publishCampaign,
  regenerateImage,
  updateDeliverable,
} from "../../api/client";
import type { PreflightPlan } from "../../api/client";
import { CHANNEL_IDS } from "../../api/types";
import type { AccountStatus, Campaign, ChannelId, ChannelStatus, DeliverablePatch, RegenerateImageRequest, Variant, VariantPatch } from "../../api/types";
import { isTokenUnsetError, readAdminToken } from "../../components/campaign/adminToken";
import { AppDock } from "../../components/campaign/AppDock";
import type { DockState, ReviewTab } from "../../components/campaign/AppDock";
import { appName } from "../../components/campaign/appName";
import { BlankLetter } from "../../components/campaign/BlankLetter";
import { campaignHref } from "../../components/campaign/CampaignIndex";
import {
  CHANNEL_FORMATS,
  TOKENLESS_CHANNELS,
  assetForVariant,
  blockingIssues,
  hashtagsForServer,
  isApproved,
  latestEventByChannel,
  usesTemplateImages,
} from "../../components/campaign/campaignModel";
import { ChannelSwitch } from "../../components/campaign/ChannelSwitch";
import { HoldButton } from "../../components/campaign/HoldButton";
import { ImageStrip } from "../../components/campaign/ImageStrip";
import { LaidPost } from "../../components/campaign/LaidPost";
import { PostPile } from "../../components/campaign/PostPile";
import { PlatformPreview } from "../../components/campaign/Previews";
import { PublishStep } from "../../components/campaign/PublishStep";
import type { SendState } from "../../components/campaign/PublishStep";
import { ResultsStep } from "../../components/campaign/ResultsStep";
import { Generating } from "../../components/campaign/StudioChrome";
import {
  blockingCount,
  currentStep,
  defaultPicks,
  joinConnected,
  needsTokenFirst,
  parsePicks,
  parseStep,
  planDestinations,
  refusedPhrase,
  resultKind,
  rowState,
  sendList,
  sendable,
  setExportInstead,
  togglePick,
  whereGate,
} from "../../components/campaign/studioFlow";
import type { Picks, StepId } from "../../components/campaign/studioFlow";
import { useAdminGate } from "../../components/campaign/useAdminGate";
import { useCampaign } from "../../components/campaign/useCampaign";
import { useDraftSaver } from "../../components/campaign/useDraftSaver";
import type { SaveState } from "../../components/campaign/useDraftSaver";
import { SaveIndicator, VariantEditor } from "../../components/campaign/VariantEditor";
import { WebsiteText } from "../../components/campaign/WebsiteText";
import { actionTitle } from "../../components/dashboard/actions";
import { gapTypeText, humanizeId, parseSuggestionKey } from "../../components/dashboard/helpers";
import { EmptyState } from "../../components/EmptyState";
import { gapsHref } from "../../components/module/modules";
import { toast } from "../../components/Toaster";
import { BrandStage } from "../../brand/BrandStage";
import { useFormat, useT } from "../../i18n";
import { Details, useDetails } from "../../settings/details";
import { brandPath } from "../../shell/paths";
import { Split } from "../../shell/Split";
import { PageError, PageLoading } from "../PageState";
import { useBrandData } from "./BrandContext";
import "../../styles/studio.css";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const channelOrder = (a: Variant, b: Variant) => CHANNEL_IDS.indexOf(a.channel) - CHANNEL_IDS.indexOf(b.channel);

// The switches survive a trip to Details (connecting an account) and reloads, per tab.
const picksKey = (cid: string) => `bv.campaignPicks.${cid}`;
function readPicks(cid: string): Picks | null {
  try {
    return parsePicks(sessionStorage.getItem(picksKey(cid)));
  } catch {
    return null;
  }
}
function writePicks(cid: string, picks: Picks): void {
  try {
    sessionStorage.setItem(picksKey(cid), JSON.stringify(picks));
  } catch {
    /* storage unavailable: the choice lasts for this visit */
  }
}

/** One save indicator for the whole draft. */
function overallSave(states: Record<string, SaveState>[]): SaveState | undefined {
  const all = states.flatMap((s) => Object.values(s));
  if (all.includes("error")) return "error";
  if (all.some((s) => s === "saving" || s === "pending")) return "saving";
  return all.includes("saved") ? "saved" : undefined;
}

export function CampaignStudio() {
  const t = useT();
  const { campaignId = "" } = useParams();
  const { brandKey, brandName, status, error: brandError, reload: reloadBrand } = useBrandData();
  const { campaign, job, error, loading, setCampaign, reload } = useCampaign(brandKey, campaignId);
  const back = (
    <Link to={brandPath(brandKey, "fixes")} className="link-arrow">
      <ArrowLeft size={18} aria-hidden="true" />
      {t("board.campaign.back")}
    </Link>
  );

  if (status === "error" || status === "loading" || (loading && !campaign))
    return (
      <Split wall={<BrandStage />}>
        <div className="module">
          {back}
          {status === "error" ? <PageError detail={brandError} onRetry={reloadBrand} /> : <PageLoading words={t("board.campaign.loading")} />}
        </div>
      </Split>
    );
  if (!campaign) {
    const missing = !(error instanceof ApiError) ? false : error.status === 404;
    return (
      <Split wall={<BrandStage />}>
        <div className="module">
        {back}
        {missing ? <EmptyState as="h1" icon="compass" title={t("board.campaign.notFound")} body={t("board.campaign.notFoundBody")} /> : <PageError detail={errorText(error)} onRetry={() => void reload()} />}
        </div>
      </Split>
    );
  }
  return <Studio key={campaign.campaign_id} back={back} brandName={brandName} campaign={campaign} job={job} setCampaign={setCampaign} reload={reload} />;
}

function Studio({
  back,
  brandName,
  campaign,
  job,
  setCampaign,
  reload,
}: {
  back: ReactNode;
  brandName: string;
  campaign: Campaign;
  job: ReturnType<typeof useCampaign>["job"];
  setCampaign: (c: Campaign) => void;
  reload: () => Promise<void>;
}) {
  const t = useT();
  const fmt = useFormat();
  const go = useNavigate();
  const location = useLocation();
  const { brandKey, latest, history } = useBrandData();
  const { runAdmin, dialog } = useAdminGate();
  const { showDetails } = useDetails();
  const cid = campaign.campaign_id;
  const panelId = useId();
  const textId = useId();

  // The newest campaign, also between renders (the publish loop reads it after each await).
  const campaignRef = useRef(campaign);
  useEffect(() => {
    campaignRef.current = campaign;
  }, [campaign]);
  const commit = useCallback(
    (c: Campaign) => {
      campaignRef.current = c;
      setCampaign(c);
    },
    [setCampaign],
  );

  // ---- this business's channels (its connected accounts) ----
  const [channels, setChannels] = useState<ChannelStatus[] | null>(null);
  const [accounts, setAccounts] = useState<AccountStatus[]>([]);
  const [channelsError, setChannelsError] = useState(false);
  const loadChannels = useCallback(() => {
    listBrandChannels(brandKey)
      .then((c) => {
        setChannels(c);
        setChannelsError(false);
      })
      .catch(() => setChannelsError(true));
    // Only for "as <account name>": an older backend without it still works.
    listAccounts(brandKey)
      .then(setAccounts)
      .catch(() => setAccounts([]));
  }, [brandKey]);
  useEffect(() => {
    loadChannels();
    // Back from connecting an account in another tab: check again.
    const onVisible = () => document.visibilityState === "visible" && loadChannels();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadChannels]);
  const statuses = useMemo(() => channels ?? [], [channels]);

  // ---- autosave (variants per channel, deliverables per index) ----
  const variantSaver = useDraftSaver<VariantPatch>(
    useCallback(
      async (channel: string, patch: VariantPatch) => commit(await patchVariant(brandKey, cid, channel as ChannelId, patch)),
      [brandKey, cid, commit],
    ),
  );
  const deliverableSaver = useDraftSaver<DeliverablePatch>(
    useCallback(
      async (key: string, patch: DeliverablePatch) => commit(await updateDeliverable(brandKey, cid, Number(key.slice(1)), patch)),
      [brandKey, cid, commit],
    ),
  );
  const flushAll = () => Promise.all([variantSaver.flushAll(), deliverableSaver.flushAll()]);

  // What the user sees: the server copy with unsaved edits on top.
  const variants = useMemo(
    () => campaign.variants.map((v) => ({ ...v, ...(variantSaver.drafts[v.channel] ?? {}) }) as Variant).sort(channelOrder),
    [campaign.variants, variantSaver.drafts],
  );
  const deliverables = useMemo(
    () => campaign.deliverables.map((d, i) => ({ ...d, ...(deliverableSaver.drafts[`d${i}`] ?? {}) })),
    [campaign.deliverables, deliverableSaver.drafts],
  );
  const view = useMemo(() => ({ ...campaign, variants, deliverables }), [campaign, variants, deliverables]);

  // ---- which screen: ?step= in the address (Back works), else where the status left it ----
  const [params, setParams] = useSearchParams();
  const step = currentStep(view, parseStep(params.get("step")));
  const screen = step === "results" ? "results" : step === "publish" ? "send" : "posts";
  const goStep = useCallback(
    (s: StepId) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("step", s);
        return next;
      }),
    [setParams],
  );

  // A new screen starts at its top, with its heading announced (not on first load).
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    headingRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [screen]);

  // ---- where it goes ----
  // Back from Details with ?connected=<channel>: that one is switched on (read once, then dropped
  // from the address below). The statuses were fetched fresh on mount, so it shows as connected.
  const [joinedChannel] = useState<ChannelId | null>(() => {
    const j = new URLSearchParams(location.search).get("connected") as ChannelId | null;
    return j && CHANNEL_IDS.includes(j) ? j : null;
  });
  const [picked, setPicked] = useState<Picks | null>(() => {
    const stored = readPicks(cid);
    if (!stored || !joinedChannel) return stored;
    const next = joinConnected(stored, joinedChannel);
    writePicks(cid, next);
    return next;
  });
  const dests = useMemo(() => planDestinations(view, statuses, accounts), [view, statuses, accounts]);
  const picks: Picks = useMemo(
    () => picked ?? joinConnected({ on: defaultPicks(dests), exportInstead: [] }, joinedChannel),
    [picked, dests, joinedChannel],
  );
  const sends = sendList(dests, picks);
  const sendKey = sends.map((d) => d.channel).join(",");
  const gate = whereGate(dests, picks);
  const savePicks = (next: Picks) => {
    setPicked(next);
    writePicks(cid, next);
  };

  const editVariant = (channel: ChannelId, patch: VariantPatch) => {
    const out = { ...patch };
    if (out.hashtags) out.hashtags = hashtagsForServer(out.hashtags);
    // Fixing a post that was on only because it needed fixing mustn't switch it off.
    const v = variants.find((x) => x.channel === channel);
    if (v && out.enabled === undefined && blockingCount(v) > 0 && v.enabled && !picks.on.includes(channel)) savePicks(togglePick(picks, channel, true));
    variantSaver.edit(channel, out);
  };

  const connected = params.get("connected");
  useEffect(() => {
    if (!connected) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("connected");
        return next;
      },
      { replace: true },
    );
  }, [connected, setParams]);
  const returnTo = `${location.pathname}?step=where`;
  const connectHref = `${brandPath(brandKey, "details")}?return=${encodeURIComponent(returnTo)}#accounts`;

  // A post with something to fix stays switched on until it is fixed or switched off: both stop sending.
  const isOn = (v: Variant) => v.enabled && (picks.on.includes(v.channel) || blockingCount(v) > 0);
  const switchChannel = (v: Variant, on: boolean) => {
    if (on) {
      if (!v.enabled) editVariant(v.channel, { enabled: true });
    } else if (blockingCount(v) > 0) {
      // A post that can't be approved has to be left out of the draft, or it would hold up the rest.
      editVariant(v.channel, { enabled: false });
    }
    savePicks(togglePick(picks, v.channel, on));
  };

  // ---- which post is showing ----
  const tabs: ReviewTab[] = [...variants.map((v) => v.channel), ...(deliverables.length ? (["web"] as const) : [])];
  const [chosen, setTab] = useState<ReviewTab | null>(joinedChannel);
  // The first one that will go, once it is known which can.
  const placed = channels !== null || channelsError;
  const tab: ReviewTab = chosen && tabs.includes(chosen) ? chosen : (variants.find(isOn)?.channel ?? tabs[0] ?? "web");
  const active = variants.find((v) => v.channel === tab) ?? null;
  const dest = active ? (dests.find((d) => d.channel === active.channel) ?? null) : null;
  const asset = active ? assetForVariant(campaign.assets, active) : null;
  const appNow = tab === "web" ? t("board.campaign.tab.website") : appName(tab, t);
  const stepTab = (by: number) => {
    const next = tabs[tabs.indexOf(tab) + by];
    if (next) setTab(next);
  };
  const dockState = (channel: ChannelId): DockState => {
    const v = variants.find((x) => x.channel === channel);
    const d = dests.find((x) => x.channel === channel);
    if (!v || !d) return "off";
    if (v.enabled && blockingCount(v) > 0) return "fix";
    if (!isOn(v)) return "off";
    const s = rowState(d, picks);
    return s === "connect" ? "ask" : s === "blocked" ? "off" : "on";
  };

  // ---- the words and the picture ----
  const pictureRef = useRef<HTMLDivElement>(null);
  const openWords = () => document.getElementById(textId)?.focus();
  const openPicture = () => pictureRef.current?.querySelector<HTMLElement>("button")?.focus();
  const [piece, setPiece] = useState(0);

  const [regenerating, setRegenerating] = useState(false);
  const [pictureError, setPictureError] = useState<{ tab: ReviewTab; text: string } | null>(null);
  const regenerate = (req: RegenerateImageRequest, channel: ChannelId) => {
    const before = new Set(campaign.assets.map((a) => a.asset_id));
    setRegenerating(true);
    setPictureError(null);
    regenerateImage(brandKey, cid, req)
      .then((c) => {
        commit(c);
        // The new picture is what was wanted for this post: use it here.
        const fresh = c.assets.find((a) => !before.has(a.asset_id) && a.format === req.format);
        if (fresh) editVariant(channel, { asset_id: fresh.asset_id });
      })
      .catch((err: unknown) => {
        // 422: the claim check refused the words for the picture, and names them.
        const phrase = err instanceof ApiError && err.status === 422 ? refusedPhrase(err.message) : null;
        const text = phrase ? t("board.campaign.image.claim", { phrase }) : t("board.campaign.toast.regenFailed");
        setPictureError({ tab: channel, text: showDetails && !phrase ? `${text} ${errorText(err)}` : text });
      })
      .finally(() => setRegenerating(false));
  };

  // ---- the server's dry run of each chosen place (what it will really do) ----
  const [plans, setPlans] = useState<{ key: string; map: Map<ChannelId, PreflightPlan> } | null>(null);
  const planKey = `${sendKey}|${campaign.updated_at}`;
  useEffect(() => {
    if (screen !== "send" || !sendKey) return;
    let cancelled = false;
    preflightCampaign(brandKey, cid, sendKey.split(",") as ChannelId[])
      .then((list) => !cancelled && setPlans({ key: planKey, map: new Map((list ?? []).map((p) => [p.channel, p])) }))
      .catch(() => !cancelled && setPlans(null));
    return () => {
      cancelled = true;
    };
  }, [screen, sendKey, planKey, brandKey, cid]);
  const planMap = plans?.key === planKey && plans.map.size > 0 ? plans.map : null;
  const goList = sendable(sends, planMap);

  // ---- approve and send (one press; one place at a time, so each shows its progress) ----
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState(false);
  const [progress, setProgress] = useState<Partial<Record<ChannelId, SendState>>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [tokenUnset, setTokenUnset] = useState(false);
  const [sentCount, setSentCount] = useState<{ i: number; n: number } | null>(null);

  const send = async (list: ChannelId[]) => {
    if (!list.length || busy) return;
    setBusy(true);
    setActionError(null);
    setTokenUnset(false);
    setProgress(Object.fromEntries(list.map((c) => [c, "waiting" as SendState])));
    setSentCount(null);
    let failed = 0;
    try {
      await flushAll();
      if (!isApproved(campaignRef.current)) {
        setApproving(true);
        const approved = await runAdmin((token) => approveCampaign(brandKey, cid, token), { promptFirst: false });
        setApproving(false);
        if (!approved) {
          setProgress({});
          return;
        }
        commit(approved);
      }
      for (let i = 0; i < list.length; i++) {
        const ch = list[i];
        setSentCount({ i: i + 1, n: list.length });
        setProgress((p) => ({ ...p, [ch]: "working" }));
        try {
          // Ask for the password up front for a real account: a try without it is logged as blocked.
          const out = await runAdmin((token) => publishCampaign(brandKey, cid, [ch], token), {
            promptFirst: !TOKENLESS_CHANNELS.includes(ch),
          });
          if (!out) {
            setProgress((p) => ({ ...p, ...Object.fromEntries(list.slice(i).map((c) => [c, "skipped" as SendState])) }));
            break;
          }
          commit(out);
          const e = latestEventByChannel(out.events ?? []).get(ch);
          const ok = !!e && (e.outcome === "published" || e.outcome === "exported");
          if (!ok) failed++;
          setProgress((p) => ({ ...p, [ch]: ok ? "done" : "failed" }));
        } catch (err) {
          failed++;
          if (isTokenUnsetError(err)) setTokenUnset(true);
          else setActionError(errorText(err));
          setProgress((p) => ({ ...p, [ch]: "failed" }));
        }
      }
      await reload(); // refused tries are logged server-side too
      loadChannels(); // quotas moved
      if (failed) toast(t.n("board.campaign.toast.publishedSome", failed));
      goStep("results");
    } catch (err) {
      if (isTokenUnsetError(err)) setTokenUnset(true);
      else setActionError(errorText(err));
    } finally {
      setApproving(false);
      setBusy(false);
      setSentCount(null);
    }
  };

  // ---- delete and write again ----
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setDeleting(false);
    try {
      const done = await runAdmin((token) => deleteCampaign(brandKey, cid, token), { promptFirst: false });
      if (done === null) return;
      variantSaver.reset();
      deliverableSaver.reset();
      try {
        sessionStorage.removeItem(picksKey(cid));
      } catch {
        /* storage unavailable */
      }
      toast(t("board.campaign.toast.deleted"));
      go(brandPath(brandKey, "fixes"));
    } catch (err) {
      if (isTokenUnsetError(err)) setTokenUnset(true);
      else toast(showDetails ? errorText(err) : t("board.campaign.error.generic"));
    }
  };
  const [redrafting, setRedrafting] = useState(false);
  const redraft = () => {
    setRedrafting(true);
    createCampaign(brandKey, campaign.recommendation_id)
      .then(({ campaign: c }) => go(campaignHref(brandKey, c.campaign_id)))
      .catch((err: unknown) =>
        toast(showDetails ? t("board.campaign.toast.createFailedWhy", { error: errorText(err) }) : t("board.campaign.toast.createFailed")),
      )
      .finally(() => setRedrafting(false));
  };

  // ---- what to say ----
  const { competitorId } = parseSuggestionKey(campaign.suggestion_key || campaign.action);
  const competitor = competitorId ? (latest?.entities?.[competitorId] ?? humanizeId(competitorId)) : null;
  const fixTitle = actionTitle(campaign.action, competitor, t);
  const gapSnap = [...history].reverse().find((s) => s.gaps?.some((g) => g.gap_id === campaign.gap_id)) ?? latest;
  const gap = gapSnap?.gaps?.find((g) => g.gap_id === campaign.gap_id);
  const gapType = gap ? gapTypeText(gap.gap_type, t) : humanizeId(campaign.gap_id);
  const generating = campaign.status === "generating";
  const failedDraft = !generating && variants.length === 0;
  const approved = isApproved(campaign);
  const practice = !!latest?.data_origin && latest.data_origin !== "live";
  const imageProviders = [...new Set(campaign.assets.map((a) => a.provider))].filter((p) => p !== "template");
  const hasResults = (campaign.events?.length ?? 0) > 0;
  const toFix = variants.filter((v) => v.enabled && blockingCount(v) > 0);
  const issues = blockingIssues(variants).length;

  const outcomes = [...latestEventByChannel(campaign.events ?? []).values()].map(resultKind);
  const posted = outcomes.filter((k) => k === "posted").length;
  const notSent = outcomes.filter((k) => k === "failed" || k === "blocked").length;
  const title = generating
    ? t("board.campaign.generating.title")
    : failedDraft
      ? t("board.campaign.failedBody")
      : screen === "send"
        ? t("board.campaign.title.send")
        : screen === "results"
          ? posted
            ? t.n("board.campaign.title.posted", posted)
            : notSent === outcomes.length
              ? t("board.campaign.title.none")
              : t("board.campaign.title.ready")
          : t("board.campaign.title.posts");

  const real = goList.some((d) => d.kind === "post");
  const askToken = readAdminToken() === null && needsTokenFirst(goList.map((d) => d.channel));
  const tokenNames = goList.filter((d) => d.needsApproval && d.channel !== "sandbox").map((d) => appName(d.channel, t));

  // ---- what stands in the way, and the one button ----
  const firstWaiting = gate.waiting[0]?.channel;
  const problem =
    issues > 0
      ? { text: t("board.campaign.bar.fix", { channel: appName(toFix[0].channel, t) }), at: toFix[0].channel }
      : gate.reason === "connect" && firstWaiting
        ? { text: t("board.campaign.bar.connect", { channel: appName(firstWaiting, t) }), at: firstWaiting }
        : null;

  const letter = deliverables[Math.min(piece, deliverables.length - 1)];
  const wall = generating ? (
    <BlankLetter />
  ) : failedDraft || screen === "results" ? (
    <BrandStage />
  ) : screen === "send" ? (
    <PostPile sends={sends} assets={campaign.assets} progress={progress} />
  ) : !placed ? (
    false
  ) : active ? (
    <LaidPost name={appNow} index={tabs.indexOf(tab)} total={tabs.length} off={!isOn(active)} onStep={stepTab} onWords={openWords} onPicture={openPicture}>
      <PlatformPreview
        variant={active}
        asset={asset}
        assets={campaign.assets}
        brandName={brandName}
        handle={brandKey.replace(/[^a-z0-9_]/gi, "").toLowerCase()}
        onPickAsset={busy ? undefined : (assetId) => editVariant(active.channel, { asset_id: assetId })}
      />
    </LaidPost>
  ) : (
    letter && (
      <div key={piece} className="laid letter" role="group" aria-label={appNow} tabIndex={0}>
        <h3>{letter.title}</h3>
        <p>{letter.body}</p>
      </div>
    )
  );

  return (
    <Split wall={wall} className={`studio is-${generating ? "writing" : screen}`}>
      <div className="module">
        {dialog}
        <div className="studio-top">
          {back}
          <SaveIndicator state={overallSave([variantSaver.states, deliverableSaver.states])} />
          {!generating && (
            <AlertDialog.Root open={deleting} onOpenChange={setDeleting}>
              <AlertDialog.Trigger className="icon-btn" aria-label={t("board.campaign.delete")} title={t("board.campaign.delete")} disabled={busy}>
                <Trash2 size={19} aria-hidden="true" />
              </AlertDialog.Trigger>
              <AlertDialog.Portal>
                <AlertDialog.Backdrop className="scrim" />
                <AlertDialog.Popup className="dialog">
                  <AlertDialog.Title render={<h2 />}>{t("board.campaign.deleteAsk")}</AlertDialog.Title>
                  <AlertDialog.Description>{t("board.campaign.deleteConfirm")}</AlertDialog.Description>
                  <div className="dialog-actions">
                    <AlertDialog.Close className="btn btn-secondary">{t("board.campaign.keep")}</AlertDialog.Close>
                    <button type="button" className="btn btn-danger" onClick={() => void remove()}>
                      {t("board.campaign.delete")}
                    </button>
                  </div>
                </AlertDialog.Popup>
              </AlertDialog.Portal>
            </AlertDialog.Root>
          )}
        </div>

        <header className="page-top">
          <div className="page-titles">
            <h1 ref={headingRef} tabIndex={-1}>
              {title}
            </h1>
            <p className="page-blurb">{t("board.campaign.for", { title: fixTitle })}</p>
          </div>
          {practice && (
            <div className="page-actions">
              <span className="chip chip-practice">{t("app.chip.practice")}</span>
            </div>
          )}
        </header>

        {tokenUnset && (
          <div className="alert alert-warn" role="alert">
            {t("board.campaign.token.unset")}
            <Details>
              <span> {t("board.campaign.token.unsetDetail")}</span>
            </Details>
          </div>
        )}
        {actionError && (
          <div className="alert alert-error" role="alert">
            {t("board.campaign.error.generic")}
            <Details>
              <span> {actionError}</span>
            </Details>
          </div>
        )}

        {generating ? (
          <Generating job={job} />
        ) : failedDraft ? (
          <div className="panel" role="alert">
            <p>{t("board.campaign.failedNext")}</p>
            {showDetails && job?.error && (
              <p className="small" lang="en">
                {job.error}
              </p>
            )}
            <button type="button" className="btn btn-primary btn-big" disabled={redrafting} onClick={redraft}>
              {t("board.campaign.retryCreate")}
            </button>
          </div>
        ) : screen === "send" ? (
          <>
            <PublishStep sends={sends} assets={campaign.assets} progress={progress} plans={planMap} />
            <div className="panel">
              <p role="status">
                {busy
                  ? approving
                    ? t("board.campaign.progress.approving")
                    : sentCount
                      ? t("board.campaign.publish.progressN", { i: sentCount.i, n: sentCount.n })
                      : t("board.campaign.publish.working")
                  : goList.length === 0
                    ? t(sends.length ? "board.campaign.publish.allBlocked" : "board.campaign.where.noneChosen")
                    : approved
                      ? t("board.campaign.publish.approvedAt", { when: fmt.relativeTime(campaign.approved_at!) || campaign.approved_at! })
                      : t("board.campaign.publish.notYet")}
                {!busy && goList.length > 0 && goList.length < sends.length && <> {t.n("board.campaign.publish.someBlocked", sends.length - goList.length)}</>}
                {askToken && !busy && <> {t("board.campaign.publish.tokenAhead", { names: tokenNames.join(", ") })}</>}
              </p>
              <div className="check-buttons">
                <HoldButton
                  className="btn btn-primary btn-big"
                  disabled={goList.length === 0 || issues > 0}
                  busy={busy}
                  hint={t("board.campaign.publish.hold")}
                  again={t("board.campaign.publish.again")}
                  onConfirm={() => void send(goList.map((d) => d.channel))}
                >
                  {busy ? t("board.campaign.publish.working") : t(real ? "board.campaign.publish.post" : "board.campaign.publish.prepare")}
                </HoldButton>
                {!busy && (
                  <button type="button" className="btn btn-ghost btn-big" onClick={() => goStep("review")}>
                    {t("board.campaign.bar.change")}
                  </button>
                )}
              </div>
            </div>
          </>
        ) : screen === "results" ? (
          <ResultsStep events={campaign.events ?? []} brandKey={brandKey} campaignId={cid} connectHref={connectHref} busy={busy} onRetry={(ch) => void send([ch])} onMore={() => goStep("where")} />
        ) : !placed ? (
          <PageLoading />
        ) : (
          <>
            {approved && <p className="alert">{t("board.campaign.reapprove")}</p>}
            <AppDock tabs={tabs} tab={tab} stateOf={dockState} panelId={panelId} onTab={setTab} />
            <div key={tab} id={panelId} role="tabpanel" aria-label={appNow} className="studio-post">
              {active && dest ? (
                <>
                  <ChannelSwitch
                    dest={dest}
                    on={isOn(active)}
                    state={isOn(active) ? rowState(dest, picks) : "off"}
                    asset={asset}
                    connectHref={connectHref}
                    locked={busy}
                    onSwitch={(on) => switchChannel(active, on)}
                    onExportInstead={(exportIt) => savePicks(setExportInstead(picks, active.channel, exportIt))}
                  />
                  <VariantEditor textId={textId} variant={active} locked={busy || !active.enabled} onChange={(patch) => editVariant(active.channel, patch)} />
                  <div ref={pictureRef}>
                    <ImageStrip
                      assets={campaign.assets}
                      active={asset}
                      channelName={appNow}
                      formats={CHANNEL_FORMATS[active.channel] ?? ["square"]}
                      busy={regenerating}
                      disabled={busy || !active.enabled}
                      error={pictureError?.tab === active.channel ? pictureError.text : null}
                      onRegenerate={(req) => regenerate(req, active.channel)}
                      onUse={(assetId) => editVariant(active.channel, { asset_id: assetId })}
                    />
                  </div>
                </>
              ) : (
                <WebsiteText deliverables={deliverables} states={deliverableSaver.states} disabled={busy} onChange={(i, patch) => deliverableSaver.edit(`d${i}`, patch)} onShow={setPiece} />
              )}
            </div>

            <div className="studio-bar" role="region" aria-label={t("board.campaign.bar.label")}>
              <p role="status">
                {problem ? problem.text : channelsError ? t("board.campaign.channels.error") : gate.count ? t.n("board.campaign.where.chosen", gate.count) : t("board.campaign.where.noneChosen")}{" "}
                {problem && problem.at !== tab && (
                  <button type="button" className="link-quiet" onClick={() => setTab(problem.at)}>
                    {t("board.campaign.bar.show")}
                  </button>
                )}
                {channelsError && (
                  <button type="button" className="link-quiet" onClick={loadChannels}>
                    {t("board.campaign.retry")}
                  </button>
                )}
              </p>
              {hasResults && (
                <button type="button" className="btn btn-ghost" onClick={() => goStep("results")}>
                  {t("board.campaign.bar.seeResults")}
                </button>
              )}
              <button type="button" className="btn btn-primary" disabled={channels === null || issues > 0 || gate.reason !== null} onClick={() => void flushAll().then(() => goStep("publish"))}>
                {t("board.campaign.bar.toPublish")}
              </button>
            </div>
          </>
        )}

        <Details block>
          <p className="small muted">
            <Link to={gapsHref(brandKey, { gapId: campaign.gap_id, runId: gapSnap?.run_id })}>{t("board.campaign.trace", { type: gapType })}</Link>
            {" · "}
            {!campaign.drafted_by || campaign.drafted_by === "template" ? t("board.campaign.badge.templateCopy") : t("board.campaign.badge.draftedBy", { by: campaign.drafted_by })}
            {usesTemplateImages(campaign.assets) && <> · {t("board.campaign.badge.templateImage")}</>}
            {imageProviders.length > 0 && <> · {t("board.campaign.badge.images", { by: imageProviders.join(", ") })}</>}
            {" · "}
            {t("board.campaign.created", { when: fmt.relativeTime(campaign.created_at) || campaign.created_at })}
          </p>
        </Details>
      </div>
    </Split>
  );
}
