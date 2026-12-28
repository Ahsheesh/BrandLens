// Your story: a check as a show for a client or a boss. The tree has the whole window; every slide gives it new ground
// and something else to show. Arrow keys or a swipe move, Escape closes, and printing gives a page per slide.
import { ArrowLeft, ArrowRight, Download, Printer, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { asQuestion, treeLabel, branchVerdict } from "../../brand/describe";
import { useAnswers } from "../../brand/useAnswers";
import { checkView } from "../../brand/view";
import { useListFormat } from "../../components/dashboard/helpers";
import { EmptyState } from "../../components/EmptyState";
import { Tree } from "../../tree/Tree";
import { treeCounts } from "../../tree/model";
import { MiniRival, RivalTree } from "../../tree/RivalTree";
import { stage } from "../../tree/stage";
import { BranchWords } from "../../tree/words";
import { useFormat, useT } from "../../i18n";
import { Logo } from "../../shell/Logo";
import { brandPath } from "../../shell/paths";
import { PlantLabel } from "../../shell/Split";
import { useBrandData } from "../brand/BrandContext";
import { PageError, PageLoading } from "../PageState";
import { drawSlide, savePicture } from "./picture";
import { neighbours, slidesOf } from "./slides";
import "../../styles/story.css";

export function StoryPage() {
  const t = useT();
  const fmt = useFormat();
  const list = useListFormat();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { brandKey, brandName, latest, labelOf, status, error: loadError } = useBrandData();
  const { answers, error } = useAnswers(brandKey, latest?.run_id);
  const view = useMemo(() => (latest && answers ? checkView(latest, answers, labelOf) : null), [latest, answers, labelOf]);
  const rivals = useMemo(() => (latest && answers && view ? neighbours(view, answers, latest, labelOf) : []), [latest, answers, view, labelOf]);
  const slides = useMemo(() => (latest && view ? slidesOf({ snapshot: latest, view, rivals, brandName, t, fmt, list }) : []), [latest, view, rivals, brandName, t, fmt, list]);
  const [index, setIndex] = useState(() => Math.max(0, Number(params.get("slide") ?? 1) - 1 || 0));
  const [chosen, setChosen] = useState<number | null>(null);

  const at = Math.min(index, Math.max(0, slides.length - 1));
  const slide = slides[at];
  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(slides.length - 1, to));
      setIndex(next);
      setChosen(null);
      setParams({ slide: String(next + 1) }, { replace: true });
    },
    [slides.length, setParams],
  );
  const close = useCallback(() => navigate(brandPath(brandKey)), [navigate, brandKey]);
  const paper = slide?.paper ?? "night";
  useLayoutEffect(() => stage.paper(paper), [paper]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The tree has its own arrow keys.
      if ((e.target as Element | null)?.closest?.('[role="slider"]')) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(at + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(at - 1);
      else if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, close, at]);

  // The pictures of a printout are only drawn when the printer asks for them.
  const sheets = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const draw = () => sheets.current?.querySelectorAll("canvas").forEach((canvas, i) => slides[i] && drawSlide(canvas, slides[i]));
    window.addEventListener("beforeprint", draw);
    return () => window.removeEventListener("beforeprint", draw);
  }, [slides]);

  const from = useRef<{ x: number; y: number } | null>(null);
  const swipe = {
    onPointerDown: (e: PointerEvent) => {
      from.current = e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
    },
    onPointerUp: (e: PointerEvent) => {
      if (!from.current) return;
      const across = e.clientX - from.current.x;
      const down = e.clientY - from.current.y;
      from.current = null;
      if (Math.abs(across) > 60 && Math.abs(across) > Math.abs(down) * 1.6) go(at + (across < 0 ? 1 : -1));
    },
  };

  if (status === "error" || error) return <PageError detail={loadError ?? error} />;
  if (status === "ready" && !latest)
    return (
      <EmptyState
        as="h1"
        title={t("hub.first.title")}
        body={t("hub.first.body")}
        primary={
          <Link to={brandPath(brandKey, "check")} className="btn btn-primary btn-big">
            {t("hub.first.cta")}
          </Link>
        }
      />
    );
  if (!view || !latest || !slide) return <PageLoading />;

  const practice = latest.data_origin && latest.data_origin !== "live";
  const counts = treeCounts(view.model);
  const real = slide.model === view.model;
  const names = latest.entities ?? {};
  const meadow = slide.id === "rivals" && rivals.length > 0;
  const tallest = Math.max(counts.named, ...rivals.map((r) => r.named), 1);
  const rise = (n: number, i: number) => ({ "--rise": n / tallest, "--col": i }) as CSSProperties;
  const save = () =>
    savePicture(
      view.model,
      {
        name: brandName,
        headline: t("story.picture.headline", { named: fmt.number(counts.named), answers: fmt.number(counts.answers) }),
        note: practice ? t("story.practice") : fmt.date(latest.collection_completed_at),
      },
      `${brandKey}-brandlens.png`,
    );

  return (
    <main className="story" id="main" tabIndex={-1} data-slide={slide.id}>
      <header className="bar story-bar">
        <p className="bar-logo">
          <Logo />
          <span>{brandName}</span>
        </p>
        <ol className="story-lines">
          {slides.map((s, i) => (
            <li key={s.id}>
              <button type="button" onClick={() => go(i)} aria-label={s.title} aria-current={i === at ? "step" : undefined} data-done={i <= at || undefined} />
            </li>
          ))}
        </ol>
        <div className="bar-tools">
          <button type="button" className="btn btn-small btn-ghost" onClick={save}>
            <Download size={17} aria-hidden="true" />
            <span>{t("story.picture")}</span>
          </button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => window.print()}>
            <Printer size={17} aria-hidden="true" />
            <span>{t("story.pdf")}</span>
          </button>
          <button type="button" className="icon-btn" onClick={close} aria-label={t("story.exit")}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="story-stage" {...swipe}>
        <div className="story-tree" style={rise(counts.named, 0)}>
          <Tree
            model={slide.model}
            label={real ? treeLabel(view.model, t) : slide.title}
            valueText={real ? (i) => t("app.tree.value", { n: i + 1, question: asQuestion(view.model.branches[i].text), verdict: branchVerdict(view.model.branches[i], names, t) }) : undefined}
            highlight={slide.highlight}
            open={!!slide.highlight}
            hoped={slide.hoped}
            pose={slide.pose}
            onChoose={setChosen}
          />
        </div>
        {meadow &&
          rivals.map((r, i) => <RivalTree key={r.id} id={r.id} className="story-rival" fills={r.fills} risen={1} depth={-0.35} style={rise(r.named, i + 1)} />)}

        <section key={slide.id} className="story-words" aria-live="polite">
          <h1>{slide.heading ?? slide.title}</h1>
          {slide.body}
        </section>

        {meadow && (
          <ul className="story-names">
            <li className="is-you">
              <b>{fmt.number(counts.named)}</b>
              <span>{brandName}</span>
            </li>
            {rivals.map((r) => (
              <li key={r.id}>
                <b>{fmt.number(r.named)}</b>
                <span>{r.name}</span>
              </li>
            ))}
          </ul>
        )}
        {real && !meadow && chosen !== null && (
          <PlantLabel className="story-label" live>
            <BranchWords model={view.model} index={chosen} names={names} />
          </PlantLabel>
        )}
      </div>

      <footer className="story-nav">
        <button type="button" className="btn btn-big btn-primary" onClick={() => (at === slides.length - 1 ? close() : go(at + 1))}>
          {t(at === slides.length - 1 ? "story.exit" : "story.next")}
          {at < slides.length - 1 && <ArrowRight size={19} aria-hidden="true" />}
        </button>
        <button type="button" className="icon-btn" onClick={() => go(at - 1)} disabled={at === 0} aria-label={t("story.prev")}>
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <span className="num sr-only">{t("story.pos", { n: at + 1, total: slides.length })}</span>
        {practice && <p className="chip chip-practice">{t("story.practice")}</p>}
      </footer>

      <div className="story-print" aria-hidden="true" ref={sheets}>
        {slides.map((s) => (
          <section key={s.id} className={`paper-${s.paper}`}>
            <canvas width={0} height={0} />
            <div>
              <h2>{s.heading ?? s.title}</h2>
              {s.body}
              {s.id === "rivals" && (
                <ul className="story-print-rivals">
                  {rivals.map((r) => (
                    <li key={r.id}>
                      <MiniRival fills={r.fills} />
                      <b>{fmt.number(r.named)}</b> {r.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p>{practice ? t("story.practice") : `${brandName} · ${fmt.date(latest.collection_completed_at)}`}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
