// Fixes: what would get AI to say your name, one move at a time.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { createCampaign, listCampaigns } from "../../api/client";
import type { BoardColumn, Campaign } from "../../api/types";
import { BrandStage } from "../../brand/BrandStage";
import { useLatestView } from "../../brand/useView";
import { CampaignsStrip } from "../../components/board/CampaignsStrip";
import { buildBoard, clearLegacyDone, listCards, migrateLegacyDone, removeCard, setStatus } from "../../components/board/boardModel";
import type { BoardCard } from "../../components/board/boardModel";
import { useBoardState } from "../../components/board/useBoardState";
import type { BoardStatus } from "../../components/board/useBoardState";
import { syncBoardWithCampaigns } from "../../components/campaign/CampaignIndex";
import { actionTitle } from "../../components/dashboard/actions";
import { groupSuggestions } from "../../components/dashboard/helpers";
import { GapList } from "../../components/GapList";
import { ModuleShell } from "../../components/module/ModuleShell";
import { TransitionLink } from "../../components/module/transition";
import { toast } from "../../components/Toaster";
import { TruthCheckCard } from "../../components/truth/TruthCheckCard";
import { Fold } from "../../components/ui/Fold";
import { T, useFormat, useT } from "../../i18n";
import { useDetails } from "../../settings/details";
import { scrollBehavior } from "../../settings/motion";
import { brandPath } from "../../shell/paths";
import { useBrandData } from "../brand/BrandContext";
import { PageLoading } from "../PageState";
import { Autopilot } from "./Autopilot";
import { branchesToWin, campaignFinder, moveQueue } from "./move";
import { Queue } from "./Queue";
import { moveWords } from "./words";
import "../../styles/fixes.css";

export function FixesPage() {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, brandName, latest, labelOf } = useBrandData();
  const { state, status, retrying, commit, retry } = useBoardState(brandKey);
  const { showDetails } = useDetails();
  const [params, setParams] = useSearchParams();

  const recs = latest?.recommendations;
  const gaps = latest?.gaps;
  const entities = latest?.entities;
  const draftFailed = latest?.recommendation_status === "failed";
  const { answers, view } = useLatestView();
  const observations = useMemo(() => (answers?.length ? new Map(answers.map((o) => [o.observation_id, o])) : null), [answers]);
  const columns = useMemo(() => buildBoard(recs, gaps, entities, state), [recs, gaps, entities, state]);
  const groups = useMemo(() => groupSuggestions(recs ?? [], new Map((gaps ?? []).map((g) => [g.gap_id, g]))), [recs, gaps]);

  // One-time import of the old checklist's "done" ticks (localStorage).
  const migratedIn = useRef<BoardStatus | null>(null);
  useEffect(() => {
    if (status === "loading" || !latest || draftFailed || migratedIn.current === status) return;
    migratedIn.current = status;
    const m = migrateLegacyDone(brandKey, state, groups);
    if (!m) return;
    if (m.migrated.length === 0) {
      if (status === "ready") clearLegacyDone(brandKey);
      return;
    }
    commit(m.state)
      .then((r) => {
        if (r !== "saved") return;
        clearLegacyDone(brandKey);
        toast(t.n("fixes.migrated", m.migrated.length));
      })
      .catch(() => {});
  }, [status, latest, draftFailed, brandKey, state, groups, commit, t]);

  const onStatus = useCallback(
    (key: string, to: BoardColumn) => {
      const next = setStatus(state, columns, key, to);
      if (next !== state) commit(next).catch(() => {});
    },
    [commit, state, columns],
  );
  const onRemove = useCallback((key: string) => void commit(removeCard(state, key)).catch(() => {}), [commit, state]);

  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    listCampaigns(brandKey)
      .then((list) => !cancelled && setCampaigns(list))
      .catch(() => !cancelled && setCampaigns([]));
    return () => {
      cancelled = true;
    };
  }, [brandKey]);
  const onCampaign = useCallback((c: Campaign) => {
    setCampaigns((list) => {
      const known = list?.find((x) => x.campaign_id === c.campaign_id);
      if (known && known.status === c.status && known.updated_at === c.updated_at) return list;
      return [c, ...(list ?? []).filter((x) => x.campaign_id !== c.campaign_id)];
    });
  }, []);

  // A fix's status follows its post (written → doing, published → done).
  const syncedFor = useRef<Campaign[] | null>(null);
  useEffect(() => {
    if (status !== "ready" || !latest || draftFailed || !campaigns?.length || syncedFor.current === campaigns) return;
    syncedFor.current = campaigns;
    const next = syncBoardWithCampaigns(state, columns, campaigns);
    if (next !== state) commit(next).catch(() => {});
  }, [status, latest, draftFailed, campaigns, state, columns, commit]);

  const campaignFor = useMemo(() => campaignFinder(campaigns ?? []), [campaigns]);

  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set<string>());
  const [picked, setPicked] = useState<string | null>(null);
  const order = useMemo(() => moveQueue(columns, campaignFor, skipped), [columns, campaignFor, skipped]);
  // A picked fix stays on the card while it is being worked on, even once it moves to Done.
  const current = (picked ? listCards(columns).find((c) => c.key === picked && c.suggestion) : undefined) ?? order[0] ?? null;

  const context = { t, fmt, labelOf, entities, observations, brandKey, runId: latest?.run_id ?? null };
  const wordsFor = (card: BoardCard) => moveWords(card, context);
  const words = current ? wordsFor(current) : null;

  const [creating, setCreating] = useState<string | null>(null);
  const write = useCallback(
    (card: BoardCard) => {
      if (creating || !card.suggestion) return;
      setCreating(card.key);
      setPicked(card.key);
      createCampaign(brandKey, card.suggestion.lead.recommendation_id)
        .then(({ campaign }) => onCampaign(campaign))
        .catch((err: unknown) => toast(showDetails && err instanceof Error ? t("fixes.writeFailedWhy", { error: err.message }) : t("fixes.writeFailed")))
        .finally(() => setCreating(null));
    },
    [creating, brandKey, onCampaign, showDetails, t],
  );

  const next = () => setPicked(null);
  const skip = () => {
    if (current) setSkipped((s) => new Set([...s, current.key]));
    next();
  };
  const done = () => {
    if (current && current.column !== "done") onStatus(current.key, "done");
    next();
  };
  const pick = (card: BoardCard) => {
    setPicked(card.key);
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  // "Let autopilot write it" on the hub lands here with ?auto=1 (and &fix= for one fix): write it at once.
  const auto = params.get("auto") === "1";
  const wanted = params.get("fix");
  const ready = status !== "loading" && campaigns !== null && !!latest;
  useEffect(() => {
    if (!auto || !ready) return;
    setParams((p) => {
      p.delete("auto");
      p.delete("fix");
      return p;
    }, { replace: true });
    const gap = recs?.find((r) => r.recommendation_id === wanted)?.gap_id;
    const card = (gap ? order.find((c) => c.suggestion?.gaps.some((g) => g.gap_id === gap)) : undefined) ?? current;
    if (!card) return;
    setPicked(card.key);
    if (!campaignFor(card)) write(card);
  }, [auto, wanted, ready, recs, order, current, campaignFor, write, setParams]);

  const gapParam = params.get("gap");
  useEffect(() => {
    if (!gapParam || !latest) return;
    const frame = requestAnimationFrame(() => document.getElementById(`gap-${gapParam}`)?.scrollIntoView({ behavior: scrollBehavior(), block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [gapParam, latest]);

  const waiting = !!latest && !draftFailed && (status === "loading" || campaigns === null);
  const notice = !latest ? "none" : draftFailed ? "draftFailed" : waiting || current ? null : listCards(columns).length > 0 ? "allDone" : "clean";
  const job = notice || waiting ? null : words;
  const evidence = job?.evidence;
  const toWin = useMemo(() => (view && evidence ? branchesToWin(view.model, evidence) : null), [view, evidence]);

  return (
    <ModuleShell
      section="fixes"
      title={
        <span key={job ? current!.key : ""} className="job-in">
          {job ? job.title : t(notice ? `fixes.${notice}.title` : "fixes.title")}
        </span>
      }
      blurb={
        job ? (
          <span key={current!.key} className="job-in">
            <T k={job.why.key} vars={job.why.vars} />
          </span>
        ) : (
          notice && t(`fixes.${notice}.body`)
        )
      }
      actions={
        notice && (
          <TransitionLink to={brandPath(brandKey, "check")} className="btn btn-primary btn-big">
            {t(notice === "none" ? "fixes.none.action" : "fixes.allDone.action")}
          </TransitionLink>
        )
      }
      wall={
        <BrandStage highlight={toWin} open>
          {!job || !view ? null : toWin ? (
            <p className="label-score">
              <b>{fmt.number(toWin.size)}</b>
              <span>
                <span>{t.n("fixes.wall.some", toWin.size)}</span>
                <span>{t("fixes.wall.hint")}</span>
              </span>
            </p>
          ) : (
            <p className="label-question">{t("fixes.wall.all")}</p>
          )}
        </BrandStage>
      }
    >
      {status === "offline" && latest && (
        <p className="alert" role="status">
          {t("fixes.offline")}{" "}
          <button type="button" className="link-quiet" onClick={retry} disabled={retrying}>
            {t(retrying ? "fixes.retrying" : "fixes.again")}
          </button>
        </p>
      )}
      {waiting && <PageLoading words={t("fixes.loading")} />}
      {job && current && (
        <Autopilot
          key={current.key}
          brandKey={brandKey}
          brandName={brandName}
          words={job}
          position={Math.max(1, order.findIndex((c) => c.key === current.key) + 1)}
          total={Math.max(1, order.length)}
          campaign={campaignFor(current)}
          creating={creating === current.key}
          onWrite={() => write(current)}
          onSkip={skip}
          onDone={done}
          onCampaign={onCampaign}
        />
      )}
      {latest && !draftFailed && !waiting && (
        <Queue
          columns={columns}
          order={order}
          currentKey={current?.key ?? null}
          wordsFor={wordsFor}
          titleOf={(card) => actionTitle(card.action, card.competitor, t)}
          onPick={pick}
          onStatus={onStatus}
          onRemove={onRemove}
          since={latest.collection_completed_at}
        />
      )}
      {latest && <TruthCheckCard brandKey={brandKey} runId={latest.run_id} gaps={latest.gaps} labelOf={labelOf} />}
      <CampaignsStrip brandKey={brandKey} campaigns={campaigns} />
      {latest && latest.gaps.length > 0 && (
        <Fold title={t("fixes.found")} count={fmt.number(latest.gaps.length)} open={!!gapParam}>
          <p>{t("fixes.foundHint")}</p>
          <GapList gaps={latest.gaps} brandKey={brandKey} runId={latest.run_id} entities={latest.entities} selectedGapId={gapParam} labelOf={labelOf} />
        </Fold>
      )}
    </ModuleShell>
  );
}
