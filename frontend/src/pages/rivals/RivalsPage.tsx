// Rivals: everyone AI named, longest first. Pick one and their blue tree grows on the wall next to yours.
import { ArrowRight } from "lucide-react";
import { useCallback, useMemo } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { asQuestion } from "../../brand/describe";
import { useAnswers } from "../../brand/useAnswers";
import { onlyTheyWin, rivalsOf } from "../../brand/view";
import { CompetitorBars } from "../../components/dashboard/CompetitorBars";
import { RivalSuggestions } from "../../components/dashboard/RivalSuggestions";
import { EmptyState } from "../../components/EmptyState";
import { ModuleShell } from "../../components/module/ModuleShell";
import { MiniTree } from "../../tree/MiniTree";
import { buildTree, treeCounts, branchesFor } from "../../tree/model";
import { MiniRival } from "../../tree/RivalTree";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { brandPath } from "../../shell/paths";
import { useBrandData } from "../brand/BrandContext";
import { PageError, PageLoading } from "../PageState";
import { Duel } from "./Duel";
import "../../styles/rivals.css";

export function RivalsPage() {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  const { brandKey, brandName, latest, labelOf, reload, status } = useBrandData();
  const { answers, error } = useAnswers(brandKey, latest?.run_id);
  const [params, setParams] = useSearchParams();

  const rivals = useMemo(() => (latest && answers ? rivalsOf(answers, latest).sort((a, b) => b.named - a.named) : []), [latest, answers]);
  const rival = rivals.find((r) => r.id === params.get("who")) ?? rivals[0] ?? null;
  const joined = params.get("view") === "wins";

  const models = useMemo(
    () => new Map(answers ? rivals.map((r) => [r.id, buildTree(answers, { labelOf, metrics: latest?.metrics_v2, rival: r.id })]) : []),
    [answers, rivals, labelOf, latest],
  );
  const model = rival ? models.get(rival.id) : undefined;
  const wins = useMemo(() => (rival && answers ? onlyTheyWin(answers, rival.id) : []), [answers, rival]);
  const winBranches = useMemo(() => (model ? branchesFor(model, wins.flatMap((w) => w.refs)) : new Set<number>()), [model, wins]);
  const counted = model ? treeCounts(model) : null;

  const set = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const read = useCallback(
    (i: number) => {
      const refs = model?.branches[i]?.answers.map((a) => a.id);
      if (refs?.length) navigate(`${brandPath(brandKey, "answers")}?refs=${encodeURIComponent(refs.join(","))}`);
    },
    [model, navigate, brandKey],
  );

  // Up and down move through the list, the way a list of choices should.
  const move = (e: KeyboardEvent<HTMLOListElement>) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step || !rival) return;
    e.preventDefault();
    const at = (rivals.findIndex((r) => r.id === rival.id) + step + rivals.length) % rivals.length;
    set("who", rivals[at].id);
    e.currentTarget.querySelectorAll("button")[at]?.focus();
  };

  let body;
  if (error) body = <PageError detail={error} />;
  else if (status === "loading" || (latest && !answers)) body = <PageLoading />;
  else if (!latest || !rival || !model || !counted)
    body = (
      <EmptyState
        title={t(latest ? "rivals.empty.title" : "rivals.none.title")}
        body={t(latest ? "rivals.empty.body" : "rivals.none.body")}
        primary={
          <Link to={latest ? `${brandPath(brandKey, "details")}#profile` : brandPath(brandKey, "check")} className="btn btn-primary">
            {t(latest ? "rivals.empty.cta" : "rivals.none.cta")}
          </Link>
        }
      />
    );
  else {
    const h2h = latest.metrics_v2?.head_to_head[rival.id];
    const share = (named: number) => ({ "--share": `${counted.answers ? (100 * named) / counted.answers : 0}%` }) as CSSProperties;
    const above = rivals.filter((r) => r.named > counted.named).length;
    const you = (
      <li key="you" className="stand is-you" style={share(counted.named)}>
        <MiniTree model={model} />
        <span>{t("rivals.youNamed", { name: brandName })}</span>
        <b className="num">{fmt.number(counted.named)}</b>
      </li>
    );
    body = (
      <>
        <ol className="standing" aria-label={t("rivals.list")} onKeyDown={move}>
          {rivals.map((r, i) => (
            <Standing key={r.id} before={i === above && you}>
              <button type="button" className="stand" style={share(r.named)} aria-pressed={r.id === rival.id} aria-label={`${r.name}. ${t.n("rivals.named", r.named, { n: fmt.number(r.named) })}`} onClick={() => set("who", r.id)}>
                <MiniRival fills={models.get(r.id)!.branches.map((p) => p.rival)} />
                <span>{r.name}</span>
                <b className="num">{fmt.number(r.named)}</b>
              </button>
            </Standing>
          ))}
          {above === rivals.length && you}
        </ol>

        <section className="panel" aria-labelledby="rival-wins">
          <h2 id="rival-wins">{wins.length ? t("rivals.onlyThey", { rival: rival.name }) : t("rivals.onlyTheyNone", { rival: rival.name })}</h2>
          <p>
            {t(rival.named === counted.named ? "rivals.say.level" : rival.named > counted.named ? "rivals.say.behind" : "rivals.say.ahead", { rival: rival.name, total: fmt.number(counted.answers) })}{" "}
            {h2h && h2h.wins + h2h.losses > 0 && t("rivals.headToHead", { wins: fmt.number(h2h.wins), losses: fmt.number(h2h.losses), rival: rival.name })}
          </p>
          {wins.length > 0 && (
            <>
              <div className="card switch-row">
                <b id="rival-joined">{t("rivals.join")}</b>
                <button type="button" role="switch" className="switch" aria-checked={joined} aria-labelledby="rival-joined" onClick={() => set("view", joined ? null : "wins")} />
              </div>
              <ul className="lines rival-wins">
                {wins.map((w) => (
                  <li key={w.id}>
                    <Link to={`${brandPath(brandKey, "answers")}?refs=${encodeURIComponent(w.refs.join(","))}`}>
                      <span>{asQuestion(w.text)}</span>
                      <small>{t.n("rivals.onlyTheyCount", w.refs.length, { rival: rival.name, n: fmt.number(w.refs.length) })}</small>
                      <ArrowRight size={18} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
              <p>
                <Link to={brandPath(brandKey, "fixes")} className="btn btn-primary btn-big">
                  {t("rivals.fix")}
                </Link>
              </p>
            </>
          )}
        </section>

        <Details>
          <section className="panel" aria-labelledby="rival-share">
            <h2 id="rival-share">{t("rivals.allFigures")}</h2>
            <CompetitorBars summary={latest.mention_summary} entities={latest.entities} selfName={brandName} metrics={latest.metrics_v2} />
          </section>
        </Details>
      </>
    );
  }

  return (
    <ModuleShell
      section="rivals"
      title={t("rivals.title")}
      blurb={counted ? t("rivals.blurb", { total: fmt.number(counted.answers) }) : undefined}
      wall={rival && model && latest ? <Duel model={model} rival={rival} names={latest.entities ?? {}} wins={winBranches} joined={joined && wins.length > 0} onOpen={read} /> : undefined}
    >
      {body}
      {latest && <RivalSuggestions brandKey={brandKey} version={latest.run_id} onTracked={reload} />}
    </ModuleShell>
  );
}

/** One rival's row, with yours slipped in above it where you belong. */
function Standing({ before, children }: { before: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      {before}
      <li>{children}</li>
    </>
  );
}
