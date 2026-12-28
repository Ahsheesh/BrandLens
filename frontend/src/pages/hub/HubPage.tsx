// The hub: the plant in the middle with every leaf open, one for each answer; the four modules joined to it by its own live
// roots; and one thing to do next. Pointing at a branch asks its question. Pointing at a module brings forward the branches
// it is about.
import { ArrowRight, ScanSearch } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getBoard, getBrief, listCampaigns } from "../../api/client";
import { useAsync } from "../../api/useAsync";
import { asQuestion, treeLabel, branchVerdict } from "../../brand/describe";
import { useLatestView } from "../../brand/useView";
import type { CheckView } from "../../brand/view";
import { buildBoard } from "../../components/board/boardModel";
import { Change, Next, Problem } from "../../components/brief/WeeklyBrief";
import { HonestyBanners } from "../../components/dashboard/Banners";
import { actionTitle } from "../../components/dashboard/actions";
import { useListFormat } from "../../components/dashboard/helpers";
import { toast } from "../../components/Toaster";
import { Tree } from "../../tree/Tree";
import { POSES } from "../../tree/looks";
import { blankTree, branchesFor } from "../../tree/model";
import { ageOf, FULL, tallOf } from "../../tree/plant";
import { Roots } from "../../tree/Roots";
import type { RootTo } from "../../tree/Roots";
import { LeafMark, Sprigs } from "../../tree/Sprigs";
import { stage } from "../../tree/stage";
import { useFlow } from "../../tree/useFlow";
import { T, useFormat, useT } from "../../i18n";
import { readFlag, writeFlag } from "../../settings/persisted";
import { useMediaQuery } from "../../settings/useMediaQuery";
import { MODULES } from "../../shell/ModuleNav";
import { brandPath } from "../../shell/paths";
import type { ModuleKey } from "../../shell/paths";
import { useBrandData } from "../brand/BrandContext";
import { campaignFinder, moveQueue, stageOf } from "../fixes/move";
import { PageError, PageLoading } from "../PageState";
import { AnalysisPreview, DetailsPreview, FixesPreview, RivalsPreview } from "./previews";
import "../../styles/hub.css";

type Module = Exclude<ModuleKey, "hub">;
const CARDS = MODULES.filter((m): m is (typeof MODULES)[number] & { key: Module } => m.key !== "hub");
const BESIDE: RootTo[] = [
  { id: "details", side: "right", flow: "in", edge: true },
  { id: "analysis", side: "left", edge: true },
  { id: "rivals", side: "right", edge: true },
  { id: "fixes", side: "left", edge: true },
];
/** Where the cards stand under the plant, a root would run through the words between them. */
const NONE: RootTo[] = [];
/** The first plant, before anybody has asked AI anything. */
const SEEDLING = 0.24;

function Headline({ view }: { view: CheckView }) {
  const { named, answers } = view.counts;
  if (named === 0) return <T k="hub.headline.none" />;
  if (named === answers) return <T k="hub.headline.all" />;
  return <T k={named === 1 ? "hub.headline.some_one" : "hub.headline.some_other"} vars={{ n: named, total: answers }} />;
}

/** "17 questions, asked 3 times each of Google Gemini and Groq." */
function useAsked(view: CheckView | null, practice: boolean): string {
  const t = useT();
  const list = useListFormat();
  if (!view) return "";
  const { questions, answers } = view.counts;
  const ais = list(view.model.ais.map((a) => a.label));
  const times = answers / (questions * view.model.ais.length);
  if (practice) return Number.isInteger(times) && times > 1 ? t("hub.askedPractice", { questions, times }) : t("hub.askedPracticeOnce", { questions });
  return Number.isInteger(times) && times > 1 ? t("hub.asked", { questions, ais, times }) : t("hub.askedOnce", { questions, ais });
}

function ModuleCard({ id, title, about, onPoint, children, to }: { id: Module; title: string; about: string; to: string; onPoint: (m: Module | null) => void; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="module-card"
      data-module={id}
      data-root={id}
      onPointerEnter={(e) => e.pointerType === "mouse" && onPoint(id)}
      onPointerLeave={() => onPoint(null)}
      onFocus={() => onPoint(id)}
      onBlur={() => onPoint(null)}
    >
      <h2>
        {title}
        <ArrowRight size={20} strokeWidth={1.6} aria-hidden="true" />
      </h2>
      <p className="module-about">{about}</p>
      {children}
    </Link>
  );
}

export function HubPage() {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  const { brandKey, brandName, latest, history, questions, labelOf, status, error, reload } = useBrandData();
  const { view, error: answersError } = useLatestView();
  const briefState = useAsync(() => getBrief(brandKey), [brandKey, latest?.run_id]);
  const brief = briefState.status === "ready" ? briefState.data : null;
  const boardState = useAsync(() => getBoard(brandKey), [brandKey]);
  const campaigns = useAsync(() => listCampaigns(brandKey), [brandKey]);
  const [pointed, setPointed] = useState<Module | null>(null);
  // The question being looked at. It stays until the hand leaves the plant and its words, so the link in them can be reached.
  const [asking, setAsking] = useState<number | null>(null);
  const ask = useCallback((i: number | null) => i !== null && setAsking(i), []);
  const wall = useRef<HTMLElement>(null);
  const narrow = useMediaQuery("(max-width: 900px)");

  useFlow(wall, !!view || status);

  const blank = useMemo(() => blankTree(questions?.scored_count || 17), [questions?.scored_count]);
  const names = latest?.entities ?? {};
  const asked = useAsked(view, !!latest && latest.data_origin !== "live");
  const lead = view && [...view.rivals].sort((a, b) => b.named - a.named)[0];

  // The same queue as on the Fixes page, or null while it isn't known yet.
  const fixes = useMemo(() => {
    if (!latest || boardState.status === "loading" || campaigns.status === "loading") return null;
    const columns = buildBoard(latest.recommendations, latest.gaps, latest.entities, boardState.status === "ready" ? boardState.data : null);
    const written = campaignFinder(campaigns.status === "ready" ? campaigns.data : []);
    const order = moveQueue(columns, written);
    return { order, waiting: !!order[0] && stageOf(written(order[0])) === "review" };
  }, [latest, boardState, campaigns]);
  const first = fixes?.order[0]?.suggestion;
  const titles = useMemo(() => fixes?.order.slice(0, 3).map((f) => actionTitle(f.action, f.competitor, t)) ?? [], [fixes, t]);

  // The questions each module is about.
  const about = useMemo<Partial<Record<Module, ReadonlySet<number>>>>(() => {
    if (!view || !latest) return {};
    const where = (test: (s: CheckView["model"]["branches"][number]) => boolean) => new Set(view.model.branches.flatMap((s, i) => (test(s) ? [i] : [])));
    return {
      analysis: where((s) => s.named > 0),
      rivals: where((s) => s.named === 0 && s.others.length > 0),
      fixes: branchesFor(view.model, new Set(first?.refs)),
    };
  }, [view, latest, first]);

  const open = useCallback(
    (i: number) => {
      const branch = view?.model.branches[i];
      if (branch) navigate(`${brandPath(brandKey, "answers")}?refs=${encodeURIComponent(branch.answers.map((a) => a.id).join(","))}`);
    },
    [view, navigate, brandKey],
  );

  // The firefly brings the question, or flies to the card.
  useEffect(() => {
    stage.guide(() => {
      if (asking !== null) {
        const words = wall.current?.querySelector(".hub-question span")?.getBoundingClientRect();
        return words ? { x: Math.min(window.innerWidth - 30, words.right + 44), y: words.top + 8, look: -1 } : null;
      }
      const card = pointed && wall.current?.querySelector(`[data-root="${pointed}"]`)?.getBoundingClientRect();
      if (!card) return null;
      const left = card.left < window.innerWidth / 3;
      return { x: left ? card.right + 8 : card.left - 8, y: card.top - 26, look: left ? -1 : 1 };
    });
    return () => stage.guide(null);
  }, [asking, pointed]);

  // The first time any AI says this name, say so. Once.
  const firstLight = !!latest && latest.mentioned_count > 0 && history.length > 1 && history.slice(0, -1).every((s) => s.mentioned_count === 0);
  useEffect(() => {
    const key = `bv.firstLight.${brandKey}`;
    if (!view || !firstLight || readFlag(key, false)) return;
    writeFlag(key, true);
    const timer = setTimeout(() => toast(t("hub.firstLight")), 1500);
    return () => clearTimeout(timer);
  }, [view, firstLight, brandKey, t]);

  if (status === "error" || answersError) return <PageError detail={error ?? answersError} onRetry={reload} />;
  if (status === "loading" || (latest && !view)) return <PageLoading />;

  const lit = pointed && about[pointed]?.size ? about[pointed] : null;
  const age = view ? ageOf(view.score ?? 0) : SEEDLING;
  const branch = asking === null ? undefined : view?.model.branches[asking];
  const previews: Record<Module, ReactNode> = {
    details: <DetailsPreview />,
    analysis: <AnalysisPreview brief={brief} />,
    rivals: <RivalsPreview view={view} />,
    fixes: <FixesPreview checked={!!latest} ready={fixes?.order.length ?? null} waiting={!!fixes?.waiting} titles={titles} />,
  };

  return (
    <div className="hub">
      <section ref={wall} className="hub-wall" aria-label={brandName}>
        <header className="hub-head">
          <h1>{view ? <Headline view={view} /> : t("hub.first.title")}</h1>
          <p>
            {view ? (
              <>
                {asked} {lead && lead.named > 0 && t.n("hub.rival", lead.named, { rival: lead.name })}
              </>
            ) : (
              t("hub.first.body")
            )}
          </p>
        </header>

        <Roots area={wall} to={narrow ? NONE : BESIDE} active={pointed} />
        <div
          className="hub-middle"
          onPointerLeave={(e) => e.pointerType === "mouse" && setAsking(null)}
          onBlur={(e: FocusEvent<HTMLDivElement>) => !e.currentTarget.contains(e.relatedTarget) && setAsking(null)}
          onKeyDown={(e) => e.key === "Escape" && setAsking(null)}
        >
          <div className="hub-plant" style={{ "--tall": (tallOf(age) / (2 * FULL)).toFixed(4) } as CSSProperties}>
            {view ? (
              <Tree
                model={view.model}
                label={treeLabel(view.model, t)}
                valueText={(i) => t("app.tree.value", { n: i + 1, question: asQuestion(view.model.branches[i].text), verdict: branchVerdict(view.model.branches[i], names, t) })}
                onOpen={open}
                onChoose={ask}
                current={asking}
                highlight={lit}
                pose={POSES.middle}
                age={age}
                counted
                unfold={brandKey}
              />
            ) : (
              <Tree model={blank} age={age} label={t("app.tree.labelEmpty")} pose={POSES.middle} counted unfold={brandKey} />
            )}
          </div>
          {view ? (
            <div className="hub-words">
              <Sprigs branches={view.model.branches} chosen={asking} highlight={lit} onPoint={ask} onOpen={open} />
              {branch && asking !== null ? (
                <div className="hub-asked">
                  <p className="hub-question">
                    <span>{asQuestion(branch.text)}</span>
                  </p>
                  <p className="hub-verdict">
                    {branchVerdict(branch, names, t)}
                    <button type="button" className="link-arrow" onClick={() => open(asking)}>
                      <span>{t("app.tree.read")}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </p>
                </div>
              ) : (
                <ul className="hub-key">
                  {([["you", view.counts.named], ["rival", view.counts.rivalOnly], ["nobody", view.counts.nobody]] as const).map(([kind, n]) => (
                    <li key={kind}>
                      <LeafMark kind={kind} />
                      {t(`hub.key.${kind}`)} <b className="num">{fmt.number(n)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <Link to={brandPath(brandKey, "check")} className="btn btn-primary btn-big">
              <ScanSearch size={19} aria-hidden="true" />
              {t("hub.first.cta")}
            </Link>
          )}
        </div>

        {CARDS.map((m) => (
          <ModuleCard key={m.key} id={m.key} to={brandPath(brandKey, m.to)} title={t(m.label)} about={t(`hub.${m.key}.about`)} onPoint={setPointed}>
            {previews[m.key]}
          </ModuleCard>
        ))}

        {view && latest && (
          <div className="hub-foot">
            <p>
              {t("hub.checked", { when: fmt.relativeTime(latest.collection_completed_at) })}
              {latest.data_origin !== "live" && (
                <span className="chip chip-practice" title={t("app.chip.practiceHint")}>
                  {t("app.chip.practice")}
                </span>
              )}
            </p>
            <Link to={brandPath(brandKey, "check")} className="link-arrow">
              <span>{t("hub.again")}</span>
            </Link>
            <Link to={brandPath(brandKey, "story")} className="link-arrow">
              <span>{t("hub.story")}</span>
            </Link>
          </div>
        )}
      </section>

      {latest && (
        <div className="hub-sheet" data-covers="">
          {brief && brief.next.kind !== "first_run" && (
            <section aria-labelledby="hub-next">
              <h2 id="hub-next">{t("hub.next.title")}</h2>
              <div className="next-step">
                <Next brief={brief} />
              </div>
            </section>
          )}
          {brief && (
            <>
              <section aria-labelledby="hub-moved">
                <h2 id="hub-moved">{t("hub.week.moved")}</h2>
                {brief.changed.length === 0 ? (
                  <p>{t("hub.week.nothingMoved")}</p>
                ) : (
                  <ul className="lines">
                    {brief.changed.map((c, i) => (
                      <li key={i}>
                        <Change c={c} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="hub-wrong">
                <h2 id="hub-wrong">{t("hub.week.wrong")}</h2>
                {brief.wrong.length === 0 ? (
                  <p>{t("hub.week.nothingWrong")}</p>
                ) : (
                  <ul className="lines">
                    {brief.wrong.map((w, i) => (
                      <li key={i}>
                        <Problem w={w} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
          <HonestyBanners snapshot={latest} questions={questions} brandKey={brandKey} labelOf={labelOf} />
        </div>
      )}
    </div>
  );
}
