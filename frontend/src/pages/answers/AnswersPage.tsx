// Answers, as the chat your customer had: the tree is the index and the sheet is a reader. The address holds the filters
// and the answer being read; moving about replaces it, so Back leaves to wherever you came from. The answer is kept in ?at=
// while you read: a new path would count as a new page and take focus from the tree.
import { ChevronLeft, ChevronRight, List, Search, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { asQuestion } from "../../brand/describe";
import type { Observation } from "../../api/types";
import { useAnswers } from "../../brand/useAnswers";
import { EmptyState } from "../../components/EmptyState";
import { ModuleShell } from "../../components/module/ModuleShell";
import { Sheet } from "../../components/Sheet";
import { kindOf } from "../../tree/model";
import { useIntentLabel } from "../../format";
import { useFormat, useT } from "../../i18n";
import { useReducedMotion } from "../../settings/motion";
import { useMediaQuery } from "../../settings/useMediaQuery";
import { brandPath } from "../../shell/paths";
import { useBrandData } from "../brand/BrandContext";
import { PageError, PageLoading } from "../PageState";
import { firstAnswer, reading } from "./model";
import type { Filters, KindFilter, Question } from "./model";
import { Reader } from "./Reader";
import { Wall } from "./Wall";
import "../../styles/answers.css";

const KINDS: KindFilter[] = ["all", "you", "rival", "nobody"];

export function AnswersPage() {
  const t = useT();
  const fmt = useFormat();
  const reduced = useReducedMotion();
  const compact = useMediaQuery("(max-width: 900px)");
  const { observationId } = useParams<{ observationId: string }>();
  const [params, setParams] = useSearchParams();
  const { brandKey, latest, history, labelOf } = useBrandData();

  const runParam = params.get("run");
  const runId = runParam ?? latest?.run_id ?? null;
  const snapshot = runId === latest?.run_id ? latest : (history.find((s) => s.run_id === runId) ?? null);
  const { answers, error } = useAnswers(brandKey, runId);
  const names = snapshot?.entities ?? {};

  const kind = (KINDS as string[]).includes(params.get("show") ?? "") ? (params.get("show") as KindFilter) : "all";
  const ai = params.get("ai") ?? "all";
  const intent = params.get("type") ?? "all";
  const text = params.get("q") ?? "";
  const refsParam = params.get("refs");
  const refs = useMemo(() => (refsParam ? new Set(refsParam.split(",").filter(Boolean)) : null), [refsParam]);
  const filters = useMemo<Filters>(() => ({ kind, ai, intent, text, refs }), [kind, ai, intent, text, refs]);

  const wanted = params.get("at");
  const open = wanted ? (answers?.find((o) => o.observation_id === wanted) ?? null) : null;
  // Questions with your name in them are never counted, so they are left out unless asked for.
  const withOwn = params.get("named") === "1" || !!refs || open?.scored === false;
  const unscored = useMemo(() => (answers ?? []).filter((o) => o.scored === false).length, [answers]);
  const pool = useMemo(() => (answers ?? []).filter((o) => withOwn || o.scored !== false), [answers, withOwn]);
  const { model, questions, shown } = useMemo(() => reading(pool, filters), [pool, filters]);
  const outside = useMemo(() => new Set(model.branches.map((_, i) => i).filter((i) => !questions[i].matching.length)), [model, questions]);

  // The page being read: the answer in the address, or the first one the filters leave.
  const openFits = open && (ai === "all" || open.provider_id === ai) ? open : null;
  const at = openFits ? questions.findIndex((q) => q.answers.includes(openFits)) : questions.findIndex((q) => q.matching.length > 0);
  const question: Question | undefined = questions[at];
  const answer = openFits ?? (question && firstAnswer(question));
  const step = answer ? shown.indexOf(answer) : -1;

  // Which side the next page comes in from.
  const [seen, setSeen] = useState({ at, from: 1 as 1 | -1 });
  if (seen.at !== at) setSeen({ at, from: at > seen.at ? 1 : -1 });

  const reader = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);
  const [filtering, setFiltering] = useState(false);

  /** A new page starts at its top, if that had scrolled away. */
  const toTop = useCallback(
    (force = false) => {
      const el = reader.current;
      if (el && (force || el.getBoundingClientRect().top < 0)) el.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
    },
    [reduced],
  );

  const go = useCallback(
    (id: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("at", id);
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [setParams],
  );
  const turn = useCallback(
    (i: number) => {
      const next = questions[i] && firstAnswer(questions[i]);
      if (next) {
        go(next.observation_id);
        toTop();
      }
    },
    [questions, go, toTop],
  );
  const stepAnswer = useCallback(
    (by: 1 | -1) => {
      // From an answer the filters leave out, start at the nearest page that has one.
      const from = step >= 0 ? step : by > 0 ? -1 : shown.length;
      const next = shown[from + by];
      if (next) {
        go(next.observation_id);
        toTop();
      }
    },
    [step, shown, go, toTop],
  );
  const stepQuestion = (by: 1 | -1) => {
    for (let i = at + by; i >= 0 && i < questions.length; i += by) if (questions[i].matching.length) return turn(i);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if ((e.target as Element).closest?.("input, select, textarea, dialog, [role=slider], [role=switch], [role=menu], .table-scroll")) return;
      e.preventDefault();
      stepAnswer(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepAnswer]);

  // Changing a filter starts again from the first answer it leaves.
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("at");
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const clear = () => setParams(runParam ? { run: runParam } : {}, { replace: true, preventScrollReset: true });

  // An answer's own address opens the reader at that answer.
  if (observationId) {
    const next = new URLSearchParams(params);
    next.set("at", observationId);
    return <Navigate to={`${brandPath(brandKey, "answers")}?${next}`} replace />;
  }

  const shell = { section: "analysis" as const, title: t("answers.title"), blurb: t("answers.blurb") };

  if (!runId) {
    return (
      <ModuleShell {...shell}>
        <EmptyState
          title={t("answers.empty.title")}
          body={t("answers.empty.body")}
          primary={
            <Link to={brandPath(brandKey, "check")} className="btn btn-primary">
              {t("answers.empty.cta")}
            </Link>
          }
        />
      </ModuleShell>
    );
  }

  const controls = <FilterControls filters={filters} pool={pool} unscored={refs ? 0 : unscored} withOwn={withOwn} set={set} labelOf={labelOf} ais={[...new Set((answers ?? []).map((o) => o.provider_id))]} />;
  const active = [kind !== "all", ai !== "all", intent !== "all"].filter(Boolean).length;
  const older = runParam && latest && runParam !== latest.run_id && snapshot;

  return (
    <ModuleShell
      {...shell}
      wall={
        model.branches.length > 0 && (
          <Wall
            model={model}
            current={at < model.branches.length ? at : -1}
            outside={outside}
            onTurn={turn}
            onRead={(i) => {
              turn(i);
              toTop(true);
            }}
          />
        )
      }
      actions={snapshot && snapshot.data_origin !== "live" && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
    >
      {(older || refs || (wanted && answers && !open)) && (
        <div className="notes">
          {older && (
            <p className="alert">
              {t("answers.older", { date: fmt.date(snapshot.collection_completed_at) })} <Link to={brandPath(brandKey, "answers")}>{t("answers.toLatest")}</Link>
            </p>
          )}
          {refs && (
            <p className="alert">
              {t.n("answers.scoped", refs.size)}{" "}
              <button type="button" className="link-quiet" onClick={() => set("refs", null)}>
                {t("answers.scopedClear")}
              </button>
            </p>
          )}
          {wanted && answers && !open && <p className="alert">{t("answers.gone")}</p>}
        </div>
      )}

      {error ? (
        <PageError detail={error} />
      ) : !answers ? (
        <PageLoading />
      ) : (
        <>
          <div className="answers-tools">
            {!compact && controls}
            <label className="search">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">{t("answers.filter.search")}</span>
              <input type="search" value={text} placeholder={t("answers.filter.search")} onChange={(e) => set("q", e.target.value || null)} />
            </label>
            {compact && (
              <button type="button" className="btn" onClick={() => setFiltering(true)}>
                <SlidersHorizontal size={18} aria-hidden="true" />
                {t("answers.filter.open")}
                {active > 0 && <b className="answers-active">{fmt.number(active)}</b>}
              </button>
            )}
            <p className={shown.length < pool.length ? "answers-count" : "sr-only"} role="status">
              {t.n("answers.count", shown.length)}
            </p>
          </div>

          {!question || !answer ? (
            <EmptyState
              icon="search"
              title={t("answers.none")}
              primary={
                <button type="button" className="btn btn-primary" onClick={clear}>
                  {t("answers.noneClear")}
                </button>
              }
            />
          ) : (
            <div ref={reader} className="reader">
              <Reader
                question={question}
                number={at < model.branches.length ? at + 1 : 0}
                total={model.branches.length}
                answer={answer}
                filters={filters}
                names={names}
                labelOf={labelOf}
                runId={runId}
                from={seen.from}
                onAnswer={go}
                onSwipe={stepQuestion}
              />
              <div className="pager-dock">
                <nav className="pager">
                  <button type="button" className="icon-btn" disabled={step === 0 || !shown.length} onClick={() => stepAnswer(-1)} aria-label={t("answers.previous")}>
                    <ChevronLeft size={22} aria-hidden="true" />
                  </button>
                  <span className="num">{step >= 0 ? t("answers.at", { n: step + 1, total: shown.length }) : t.n("answers.count", shown.length)}</span>
                  <button type="button" className="icon-btn" disabled={step === shown.length - 1 || !shown.length} onClick={() => stepAnswer(1)} aria-label={t("answers.next")}>
                    <ChevronRight size={22} aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setPicking(true)}>
                    <List size={17} aria-hidden="true" />
                    {t.n("answers.list.open", questions.length)}
                  </button>
                </nav>
              </div>
            </div>
          )}
        </>
      )}

      {picking && (
        <Sheet title={t("answers.list.title")} onClose={() => setPicking(false)}>
          {(close) => (
            <ol className="rows">
              {questions.map((q, i) =>
                q.matching.length === 0 ? null : (
                  <li key={q.id}>
                    <button
                      type="button"
                      className="row"
                      aria-current={i === at ? "true" : undefined}
                      onClick={() => {
                        turn(i);
                        close();
                      }}
                    >
                      <span>{asQuestion(q.text)}</span>
                      <span className="label-dots" aria-hidden="true">
                        {q.answers.map((o) => (
                          <i key={o.observation_id} className={`key key-${kindOf(o)}`} />
                        ))}
                      </span>
                      <span className="sr-only">
                        {q.scored ? t("answers.list.named", { named: q.answers.filter((o) => kindOf(o) === "you").length, total: q.answers.length }) : t("answers.list.own")}
                      </span>
                    </button>
                  </li>
                ),
              )}
            </ol>
          )}
        </Sheet>
      )}
      {filtering && (
        <Sheet title={t("answers.filter.open")} onClose={() => setFiltering(false)}>
          {(close) => (
            <>
              {controls}
              <button type="button" className="btn btn-primary btn-big" onClick={close}>
                {t("answers.filter.done")}
              </button>
            </>
          )}
        </Sheet>
      )}
    </ModuleShell>
  );
}

function FilterControls({
  filters,
  pool,
  unscored,
  withOwn,
  set,
  labelOf,
  ais,
}: {
  filters: Filters;
  pool: Observation[];
  unscored: number;
  withOwn: boolean;
  set: (key: string, value: string | null) => void;
  labelOf: (id: string) => string;
  ais: string[];
}) {
  const t = useT();
  const fmt = useFormat();
  const intentLabel = useIntentLabel();
  const mine = pool.filter((o) => (filters.ai === "all" || o.provider_id === filters.ai) && (!filters.refs || filters.refs.has(o.observation_id)));
  const count = (k: KindFilter) => (k === "all" ? mine.length : mine.filter((o) => kindOf(o) === k).length);
  const intents = [...new Set(pool.map((o) => o.intent_type).filter((i): i is string => !!i))].sort();
  return (
    <div className="answers-controls">
      <div className="pick" role="group" aria-label={t("answers.filter.label")}>
        {KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={filters.kind === k} onClick={() => set("show", k === "all" ? null : k)}>
            {k !== "all" && <span className={`key key-${k}`} aria-hidden="true" />}
            {t(`answers.filter.${k}`)} <span className="pick-count num">{fmt.number(count(k))}</span>
          </button>
        ))}
      </div>
      {ais.length > 1 && (
        <label>
          <span className="sr-only">{t("answers.filter.ai")}</span>
          <select value={filters.ai} onChange={(e) => set("ai", e.target.value === "all" ? null : e.target.value)}>
            <option value="all">{t("answers.filter.allAi")}</option>
            {ais.map((a) => (
              <option key={a} value={a}>
                {labelOf(a)}
              </option>
            ))}
          </select>
        </label>
      )}
      {intents.length > 1 && (
        <label>
          <span className="sr-only">{t("answers.filter.type")}</span>
          <select value={filters.intent} onChange={(e) => set("type", e.target.value === "all" ? null : e.target.value)}>
            <option value="all">{t("answers.filter.allTypes")}</option>
            {intents.map((i) => (
              <option key={i} value={i}>
                {intentLabel(i)}
              </option>
            ))}
          </select>
        </label>
      )}
      {unscored > 0 && (
        <label className="check-line">
          <input type="checkbox" checked={withOwn} onChange={(e) => set("named", e.target.checked ? "1" : null)} />
          <span>{t.n("answers.named", unscored)}</span>
        </label>
      )}
    </div>
  );
}
