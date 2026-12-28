// A check, from the button to the result. It happens at night. The branches of the last one let go; every AI being asked
// grows a stem to the tree; each answer that arrives opens a light in its heart. Who was named is known only once all
// of them have been read, so the branches come last, a question at a time: it names me, it names me not. Then it is day.
import NumberFlow from "@number-flow/react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getProviderUsage } from "../../api/client";
import type { ProviderProgress } from "../../api/types";
import { asQuestion, treeLabel, branchVerdict } from "../../brand/describe";
import { useAnswers } from "../../brand/useAnswers";
import { checkView, shownScore } from "../../brand/view";
import { questionsPerRun, runCalls, secondsForRun } from "../../components/runMath";
import { Tree } from "../../tree/Tree";
import { POSES } from "../../tree/looks";
import { blankTree, treeScore, heardTree } from "../../tree/model";
import { stage } from "../../tree/stage";
import { Roots } from "../../tree/Roots";
import type { RootTo } from "../../tree/Roots";
import { useFlow } from "../../tree/useFlow";
import { BranchWords, ScoreWords } from "../../tree/words";
import { T, useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { useReducedMotion } from "../../settings/motion";
import { chime } from "../../settings/sound";
import { useMediaQuery } from "../../settings/useMediaQuery";
import { brandPath } from "../../shell/paths";
import { PlantLabel } from "../../shell/Split";
import { useBrandData } from "../brand/BrandContext";
import { PageError, PageLoading } from "../PageState";
import { AiCard } from "./AiCard";
import type { Dot } from "./AiCard";
import { AskLine } from "./AskLine";
import { aiView, answersIn, changeSince, minutesLeft, quarter, revealTree, shareIn, stageOf } from "./state";
import { setTabProgress } from "./tabIcon";
import { useCheckRun } from "./useCheckRun";
import "../../styles/check.css";

const SKIPPABLE = new Set(["queued", "running", "waiting"]);
/** Every answer is in: hold still for a moment before the first branch. */
const HUSH_MS = 1100;
/** And on the last one, before the headline. */
const LAST_MS = 800;
/** All the branches together take about this long, however many there are. */
const REVEAL_MS = 4600;
/** After this long with no answer, say how long it has been, so it never looks stuck. */
const QUIET_S = 8;
const UNREAD_MS = 12_000;

export function CheckPage() {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const narrow = useMediaQuery("(max-width: 900px)");
  const [params, setParams] = useSearchParams();
  const { brandKey, latest, providers, questions, labelOf, status, error, reload } = useBrandData();
  const run = useCheckRun(brandKey, reload);
  const { job } = run;
  const [chosen, setChosen] = useState("auto");
  const [samples, setSamples] = useState(3);
  const [confirming, setConfirming] = useState(false);
  const [limits, setLimits] = useState<Record<string, number>>({});
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const { answers } = useAnswers(brandKey, latest?.run_id);
  const view = useMemo(() => (latest && answers ? checkView(latest, answers, labelOf) : null), [latest, answers, labelOf]);
  const read = !!job && !!view && latest?.run_id === job.run_id;
  const phase = stageOf(job, read);
  const running = phase === "running";

  // Who a new check would ask.
  const configured = (providers ?? []).filter((p) => p.configured);
  const liveAis = configured.filter((p) => p.kind === "live");
  const pick = liveAis.find((p) => p.provider_id === chosen);
  // With no key there is only practice to be had.
  const asked = pick ? [pick] : liveAis.length ? liveAis : configured.filter((p) => p.provider_id === "synthetic");
  const practice = providers !== null && asked.every((p) => p.kind === "offline");
  const nQuestions = questionsPerRun(questions);
  const scored = questions?.scored_count ?? 0;
  const calls = runCalls(nQuestions, samples, asked.length);
  const seconds = secondsForRun(nQuestions, samples, asked.map((p) => p.provider_id), practice);
  const ready = providers !== null && questions !== null && !run.checking;

  const branches = view?.model.branches.length ?? 0;
  const start = useCallback(() => {
    // The branches of the last check go dark, one after another.
    for (let i = 0; i < branches; i++) stage.drawing?.shed("you", i, ((i * 7) % branches) * 0.07);
    return run.start({ providers: pick ? pick.provider_id : "auto", samples });
  }, [run, pick, samples, branches]);

  // Arriving from setup, "Ask the AIs" has already been pressed.
  const go = params.get("go") === "1";
  const went = useRef(false);
  useEffect(() => {
    if (!go || !ready || went.current) return;
    went.current = true;
    setParams({}, { replace: true });
    if (!running) void start();
  }, [go, ready, running, start, setParams]);

  useEffect(() => {
    getProviderUsage().then(
      (rows) => setLimits(Object.fromEntries(rows.flatMap((r) => (r.free_tier?.requests_per_day ? [[r.provider_id, r.free_tier.requests_per_day]] : [])))),
      () => {},
    );
  }, []);

  // The tab says how far it is, so the page can be left behind.
  const share = running && job ? shareIn(job) : null;
  useEffect(() => setTabProgress(share), [share]);
  const tab = running && job?.total ? t("live.tab", { done: answersIn(job), total: job.total }) : null;
  useEffect(() => {
    if (!tab) return;
    const before = document.title;
    document.title = tab;
    return () => {
      document.title = before;
    };
  }, [tab]);
  useEffect(() => () => setTabProgress(null), []);

  // A clock while running: how long since the last answer, and the pace.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const done = job?.done ?? 0;
  const [pace, setPace] = useState<{ job: string; from: { at: number; done: number }; last: number; done: number } | null>(null);
  if (running && job && (pace?.job !== job.job_id || pace.done !== done)) {
    // Kept while rendering, so it is never a poll behind.
    setPace({ job: job.job_id, from: pace?.job === job.job_id ? pace.from : { at: now, done }, last: now, done });
  }
  const quiet = pace ? Math.max(0, Math.round((now - pace.last) / 1000)) : 0;
  const left = pace && job ? minutesLeft(pace.from, { at: now, done }, job.total) : null;

  // It names me, it names me not: a question at a time, then a breath on the last one.
  const [opened, setOpened] = useState<{ job: string; n: number }>({ job: "", n: 0 });
  const revealId = phase === "result" && job ? job.job_id : null;
  const open = !revealId ? 0 : reduced ? branches + 1 : opened.job === revealId ? opened.n : 0;
  const revealing = !!revealId && open <= branches;
  useEffect(() => {
    if (!revealId || !revealing) return;
    const wait = open === 0 ? HUSH_MS : open === branches ? LAST_MS : Math.min(300, Math.max(90, REVEAL_MS / branches));
    const timer = setTimeout(() => setOpened({ job: revealId, n: open + 1 }), wait);
    return () => clearTimeout(timer);
  }, [revealId, revealing, open, branches]);
  const chimed = useRef<string | null>(null);
  useEffect(() => {
    if (!revealId || revealing || chimed.current === revealId) return;
    chimed.current = revealId;
    chime();
  }, [revealId, revealing]);

  // Day breaks from the tree as its first branch opens.
  const day = phase === "result" && open > 0;
  useLayoutEffect(() => {
    if (!day) return stage.paper("night");
    const box = page.current?.querySelector(".tree-box")?.getBoundingClientRect();
    stage.paper("forest", box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null);
  }, [day]);

  useFlow(page, status);

  // A button that was pressed may be gone afterwards: the headline takes over, so the keyboard isn't lost.
  useEffect(() => {
    if (phase !== "ready" && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [phase]);

  // A finished check whose result never arrives shouldn't sit on "reading" for ever.
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    if (phase !== "reading") return;
    const timer = setTimeout(() => setUnread(true), UNREAD_MS);
    return () => {
      clearTimeout(timer);
      setUnread(false);
    };
  }, [phase]);

  const [branch, setBranch] = useState<number | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const openAnswers = useCallback(
    (i: number) => {
      const p = view?.model.branches[i];
      if (p) navigate(`${brandPath(brandKey, "answers")}?refs=${encodeURIComponent(p.answers.map((a) => a.id).join(","))}`);
    },
    [view, navigate, brandKey],
  );

  const progress: ProviderProgress[] = (running || phase === "reading") && job ? (job.providers ?? []) : [];

  // What a screen reader hears: each quarter, and each AI that drops out. Not every answer.
  const [said, setSaid] = useState("");
  const q = running && job ? quarter(job) : -1;
  const dropped = progress.filter((p) => p.state === "skipped").map((p) => p.provider_id).join();
  // "Simulated data" is our name for it in code; on screen it is what the answers are.
  const nameOfAi = (p: { provider_id: string; label?: string }) => (p.provider_id === "synthetic" ? t("live.practiceAi") : labelOf(p.provider_id) || p.label || p.provider_id);
  useEffect(() => {
    if (q < 0 || !job) return;
    const gone = progress.filter((p) => p.state === "skipped").map((p) => `${nameOfAi(p)}: ${t(`live.state.${aiView(p).mood}` as MessageKey)}.`);
    setSaid([t("live.heard", { n: answersIn(job), total: job.total }), ...gone].join(" "));
    // Only these two changes are worth interrupting for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, dropped]);

  // How many answers each question gets: a light for every one.
  const each = job && nQuestions ? Math.max(1, Math.round(job.total / nQuestions)) : 0;
  const heard = job ? shareIn(job) : 0;
  const model = useMemo(() => {
    if (phase === "result" && view) return revealTree(view.model, heard || 1, open);
    if (phase === "running" || phase === "reading") return heardTree((phase === "reading" && branches) || scored || 17, heard, each);
    return view?.model ?? blankTree(scored || 17);
  }, [phase, view, heard, open, branches, scored, each]);

  // One stem per AI for as long as it is being asked.
  const busy = running || phase === "reading";
  const stems = useMemo<RootTo[]>(() => {
    const side = narrow ? "top" : "right";
    if (busy) return (job?.providers ?? []).map((p) => ({ id: p.provider_id, side, flow: "in", state: aiView(p).wire }));
    return phase === "result" && view ? view.model.ais.map((a) => ({ id: a.id, side, flow: "in", state: "off" })) : [];
  }, [busy, phase, job?.providers, view, narrow]);

  if (status === "error") return <PageError detail={error} onRetry={reload} />;
  if (status === "loading") return <PageLoading />;

  const names = latest?.entities ?? {};
  const counts = view?.counts;
  const questionsHref = `${brandPath(brandKey, "details")}#questions`;
  const showingResult = phase === "result" && !revealing;
  const interactive = !!view && (showingResult || phase === "ready");
  const num = (n: number) => fmt.number(Math.round(n));
  const scoreText = (n: number) => fmt.number(shownScore(n));

  const lead = view && [...view.rivals].sort((a, b) => b.named - a.named)[0];
  const change = showingResult && job?.run_id ? changeSince(latest?.trend_verdict_v2, job.run_id) : null;
  const stoppedKey: MessageKey | null = job && phase === "ready" && (job.status === "cancelled" || job.status === "failed" || job.status === "interrupted") ? (`live.stopped.${job.status}` as MessageKey) : null;
  // Every job is "queued" for a moment; only one that stays so is behind another.
  const held = job?.status === "queued" && quiet >= 4;
  const turned = revealing && open > 0 ? view?.model.branches[open - 1] : undefined;

  const title =
    phase === "ready"
      ? t(latest ? "live.title.again" : "live.title.first")
      : running
        ? held
          ? t("live.queued")
          : t.n("live.running", scored)
        : turned
          ? t(turned.named ? "live.namesMe" : "live.namesMeNot")
          : showingResult && counts
            ? counts.named
              ? t("live.result", { named: num(counts.named), answers: num(counts.answers) })
              : t.n("live.result.none", counts.answers)
            : t(unread ? "live.unread" : "live.reading");

  // While you wait: the question whose lights are opening. It moves with the answers, never by itself.
  const list = (questions?.questions ?? []).filter((x) => x.enabled && x.scored);
  const example = running && !held ? list[Math.min(list.length - 1, Math.floor(heard * list.length))] : undefined;

  const limitRows = asked.flatMap((p) => {
    const limit = limits[p.provider_id];
    if (!limit) return [];
    const n = nQuestions * samples;
    const over = n > limit;
    return [{ id: p.provider_id, over, text: t(over ? "live.limitOver" : "live.limit", { ai: labelOf(p.provider_id), limit: num(limit), n: num(n) }) }];
  });

  const cards = progress.length
    ? progress.map((p) => {
        const v = aiView(p);
        const name = nameOfAi(p);
        const dots = Array.from({ length: v.total }, (_, i): Dot => (i < v.answered ? "in" : i < v.answered + v.failed ? "lost" : "waiting"));
        return (
          <AiCard
            key={p.provider_id}
            id={p.provider_id}
            name={name}
            dots={dots}
            figure={t("live.answered", { n: v.answered, total: v.total })}
            state={[v.seconds !== null ? t("live.state.slowFor", { s: v.seconds }) : t(`live.state.${v.mood}` as MessageKey), v.failed > 0 && t.n("live.lost", v.failed)].filter(Boolean).join(". ")}
            icon={v.stopped ? "stopped" : v.mood === "done" ? "done" : v.mood === "slow" ? "slow" : undefined}
          >
            {job?.status === "running" && SKIPPABLE.has(p.state) && !run.skippingAll && progress.length > 1 && (
              <button type="button" className="btn btn-small" onClick={() => run.skip(p.provider_id)} disabled={run.isSkipping(p.provider_id)} aria-label={t("live.skipAria", { ai: name })}>
                {run.isSkipping(p.provider_id) ? t("live.skipping") : t("live.skip")}
              </button>
            )}
            {p.note && (
              <Details>
                <p className="small" lang="en">
                  {p.note}
                </p>
              </Details>
            )}
          </AiCard>
        );
      })
    : phase === "result" && view
      ? view.model.ais.map((ai) => {
          const kinds = view.model.branches.flatMap((p) => p.answers.filter((a) => a.ai === ai.id).map((a) => a.kind));
          const named = kinds.filter((k) => k === "you").length;
          const sorted = (["you", "rival", "nobody"] as const).flatMap((k) => kinds.filter((x) => x === k));
          return (
            <AiCard
              key={ai.id}
              id={ai.id}
              name={nameOfAi({ provider_id: ai.id, label: ai.label })}
              dots={revealing ? kinds.map(() => "in") : sorted}
              figure={revealing ? t("live.answered", { n: kinds.length, total: kinds.length }) : kinds.length ? t("live.said", { named, total: kinds.length }) : t("live.noAnswers")}
            />
          );
        })
      : [];

  return (
    <div ref={page} className={`check is-${phase}${revealing ? " is-revealing" : ""}`}>
      <h1 key={turned ? `branch-${open}` : phase + String(showingResult)} ref={heading} tabIndex={-1} className={turned ? (turned.named ? "names-me" : "names-me-not") : ""}>
        {title}
      </h1>

      <div className="check-body">
        {phase === "ready" && (
          <p className="page-blurb">
            {stoppedKey ? (
              t(stoppedKey)
            ) : latest && counts ? (
              <T k="live.sub.last" vars={{ when: fmt.relativeTime(latest.collection_completed_at), named: num(counts.named), answers: num(counts.answers) }} />
            ) : (
              <T k={scored === 1 ? "live.sub.first_one" : "live.sub.first_other"} vars={{ n: scored }} />
            )}
          </p>
        )}
        {example && (
          <p key={example.text} className="check-example">
            {t("live.oneOf", { question: asQuestion(example.text) })}
          </p>
        )}
        {running && <p className="check-note">{t(held ? "live.queued.sub" : "live.running.sub")}</p>}
        {showingResult && view && (
          <p className="page-blurb">
            {lead && lead.named > 0 && <>{t.n("live.rival", lead.named, { rival: lead.name })} </>}
            {change && change.kind === "neverNamed" && t("live.change.neverNamed")}
            {change && change.kind !== "neverNamed" && (
              <>
                {t(`live.change.${change.kind}` as MessageKey, { before: scoreText(change.before), after: scoreText(change.after) })} {change.mde !== null && t("live.change.mde", { mde: num(change.mde) })}
              </>
            )}{" "}
            {latest && latest.data_origin !== "live" && (
              <span className="chip chip-practice" title={t("app.chip.practiceHint")}>
                {t("app.chip.practice")}
              </span>
            )}
          </p>
        )}
        {showingResult && job?.status === "partial" && <Note>{t("live.partial")}</Note>}
        {showingResult && latest?.admission?.admissible === false && <Note>{t("live.tooFew")}</Note>}
        {run.error && (
          <Note alert>
            {t(run.error.key)}
            <Details>
              {" "}
              <span className="small" lang="en">
                {run.error.tech}
              </span>
            </Details>
          </Note>
        )}

        {phase === "ready" && nQuestions > 0 && (
          <>
            <div className="check-buttons">
              <button type="button" className="btn btn-primary btn-big" onClick={() => void start()} disabled={run.starting || !ready}>
                {run.starting ? t("live.starting") : t(latest ? "live.goAgain" : "live.go")}
                <ArrowRight size={20} aria-hidden="true" />
              </button>
            </div>
            {ready && (
              <div className="check-plan">
                <AskLine ais={liveAis} nameOf={labelOf} chosen={pick?.provider_id ?? "auto"} onChoose={setChosen} samples={samples} onSamples={setSamples} />
                <p className="check-note">
                  {practice ? t("live.practiceNote") : seconds < 60 ? t.n("live.plan.short", calls) : t("live.plan.long", { calls: num(calls), min: Math.ceil(seconds / 60) })} {t("live.times.hint")}
                </p>
                {limitRows.map((l) =>
                  l.over ? (
                    <Note key={l.id}>{l.text}</Note>
                  ) : (
                    <Details key={l.id}>
                      <p className="check-note">{l.text}</p>
                    </Details>
                  ),
                )}
                <Details>
                  <p className="check-note">
                    {t("live.math", { questions: nQuestions, samples, ais: Math.max(1, asked.length), calls })} {t("live.models", { list: asked.map((p) => `${labelOf(p.provider_id)}${p.model ? ` (${p.model})` : ""}`).join(", ") })}
                  </p>
                </Details>
                <Link to={questionsHref} className="link-quiet">
                  {t("live.editQuestions")}
                </Link>
              </div>
            )}
          </>
        )}
        {phase === "ready" && ready && nQuestions === 0 && (
          <>
            <p className="page-blurb">{t("live.noQuestions")}</p>
            <div className="check-buttons">
              <Link to={questionsHref} className="btn btn-primary btn-big">
                {t("live.editQuestions")}
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            </div>
          </>
        )}
        {showingResult && (
          <div className="check-buttons">
            {!!latest?.recommendations?.length && (
              <Link to={`${brandPath(brandKey, "fixes")}?auto=1`} className="btn btn-primary btn-big">
                {t("live.autopilot")}
                <ArrowRight size={20} aria-hidden="true" />
              </Link>
            )}
            <Link to={brandPath(brandKey, "answers")} className={`btn btn-big ${latest?.recommendations?.length ? "" : "btn-primary"}`}>
              {t("live.read")}
            </Link>
            <button type="button" className="btn btn-ghost btn-big" onClick={run.reset}>
              {t("live.goAgain")}
            </button>
          </div>
        )}
        {phase === "reading" && unread && (
          <div className="check-buttons">
            <button type="button" className="btn btn-big" onClick={reload}>
              {t("live.unread.retry")}
            </button>
          </div>
        )}
      </div>

      <Roots area={page} to={stems} active={pointed} />
      <div className="check-wall">
        <Tree
          model={model}
          label={busy && job ? t("live.heard", { n: answersIn(job), total: job.total }) : treeLabel(model, t)}
          valueText={interactive && view ? (i) => t("app.tree.value", { n: i + 1, question: asQuestion(view.model.branches[i]?.text ?? ""), verdict: view.model.branches[i] ? branchVerdict(view.model.branches[i], names, t) : "" }) : undefined}
          onOpen={interactive ? openAnswers : undefined}
          onChoose={setBranch}
          current={turned ? open - 1 : null}
          pose={POSES.opposite}
          unfold={brandKey}
        />
        {(interactive || (job && job.total > 0 && phase !== "ready")) && (
          <PlantLabel>
            {busy && job ? (
              <p className="label-score">
                <b>
                  <NumberFlow value={answersIn(job)} />
                </b>
                <span>
                  <span>{t("live.of", { total: num(job.total) })}</span>
                  <span>{running ? (quiet >= QUIET_S ? t("live.quiet", { s: quiet }) : left !== null && t.n("live.left", left)) : null}</span>
                </span>
              </p>
            ) : revealing ? (
              <p className="label-score">
                <b>
                  <NumberFlow value={Math.round(treeScore(model) ?? 0)} />
                </b>
                <span>
                  <span>{t("app.score.outOf")}</span>
                  <span />
                </span>
              </p>
            ) : view && branch !== null ? (
              <BranchWords model={view.model} index={branch} names={names} onOpen={openAnswers} />
            ) : view ? (
              <ScoreWords score={view.score} range={view.range} />
            ) : null}
          </PlantLabel>
        )}
      </div>

      {cards.length > 0 && (
        <ul className="ai-cards" onPointerOver={(e) => setPointed((e.target as Element).closest("[data-root]")?.getAttribute("data-root") ?? null)} onPointerLeave={() => setPointed(null)}>
          {cards}
        </ul>
      )}

      {running && job && (
        <div className="check-stop">
          {confirming && !run.cancelling ? (
            <div role="group" aria-label={t("live.stopAsk")}>
              <p>{t("live.stopAsk")}</p>
              <button type="button" className="btn" onClick={() => setConfirming(false)} autoFocus>
                {t("live.stopNo")}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirming(false);
                  void run.cancel();
                }}
              >
                {t("live.stopYes")}
              </button>
            </div>
          ) : (
            <div>
              {job.status === "running" && answersIn(job) > 0 && (
                <button type="button" className="btn" onClick={() => run.skip(null)} disabled={run.skippingAll || run.cancelling}>
                  {run.skippingAll ? t("live.finishing") : t("live.finishNow")}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(true)} disabled={run.cancelling}>
                {run.cancelling ? t("live.stopping") : t("live.stop")}
              </button>
            </div>
          )}
        </div>
      )}
      {job && (
        <Details>
          <p className="check-note check-tech" lang="en">
            {job.job_id} · {job.status} · {job.error || job.message}
          </p>
        </Details>
      )}

      <p className="sr-only" role="status">
        {said}
      </p>
    </div>
  );
}

function Note({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <p className={`note ${alert ? "alert-error" : "alert-warn"}`} role={alert ? "alert" : undefined}>
      <TriangleAlert size={18} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
