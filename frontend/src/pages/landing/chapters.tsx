// The words of the story, one screen for each thing the tree does. Every figure the tree shows is also written here.
import { ArrowRight } from "lucide-react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { Link } from "react-router-dom";
import { shownScore } from "../../brand/view";
import { EXAMPLE_NAME, EXAMPLE_QUESTIONS, exampleAi } from "../../brand/example";
import { NameForm } from "../../components/NameForm";
import { AnswerGrid } from "../../tree/AnswerGrid";
import { onTick } from "../../tree/clock";
import { RivalTree } from "../../tree/RivalTree";
import { buildTree } from "../../tree/model";
import { stage } from "../../tree/stage";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../settings/motion";
import { checkAt, smooth, wordsAt } from "./director";
import type { ChapterId } from "./director";
import { goTo, live, playedOf, useLive } from "./scroll";
import { ILLUSTRATION } from "./illustration";
import { AIS, ANSWERS, BRANCHES, CHECK_SCORES, FILLS, KINDS, NAMED, QUESTIONS, READING, RIVALS, SEATS, SHORTLISTS, TRIES } from "./story";
import { Spot } from "./StoryTree";

const LATEST = FILLS[FILLS.length - 1];

/** One screen of the story. It stands still while the tree does its part. */
function Chapter({ id, spot, children }: { id: ChapterId; spot?: ReactNode; children: ReactNode }) {
  const on = useLive(() => wordsAt(live.where) === id);
  return (
    <section id={id} className={`ch ch-${id}`} data-on={on}>
      <div className="pin">
        {spot === undefined ? <Spot id={id} branches={LATEST} /> : spot}
        <div className="ch-words">{children}</div>
      </div>
    </section>
  );
}

/** The questions the first screen asks by itself: by turns one whose answer names the shop and one that doesn't. */
const TOUR = (() => {
  const yes = BRANCHES.flatMap((s, i) => (s.named > 2 ? [i] : []));
  const no = BRANCHES.flatMap((s, i) => (s.named === 0 ? [i] : []));
  return Array.from({ length: 6 }, (_, k) => [yes[(k * 2) % yes.length], no[(k * 3 + 1) % no.length]]).flat();
})();

/** The headline, line by line. The plant beside it stands on the last line and is exactly as tall as all of them. */
function Title({ words, children }: { words: string; children: ReactNode }) {
  const lines = words.split("\n");
  const last = lines.pop() ?? "";
  return (
    <h1 className="display">
      {lines.map((line) => (
        <Fragment key={line}>
          <span>{line}</span>{" "}
        </Fragment>
      ))}
      <span>
        {last.slice(0, -1)}
        <span className="stop">{last.slice(-1)}</span>
      </span>
      {children}
    </h1>
  );
}

/** A hairline from the branch that is being asked to the question itself. */
function Leader({ id, of, to }: { id: ChapterId; of: number | null; to: RefObject<HTMLElement | null> }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(
    () =>
      onTick(() => {
        const el = svg.current;
        const box = to.current?.getBoundingClientRect();
        const here = live.where.id === id && live.where.turning < 0.12;
        const at = of === null || !here ? null : (stage.drawing?.leafAt("you", of) ?? null);
        if (!el || !box || !at) return void el?.removeAttribute("data-on");
        const frame = el.getBoundingClientRect();
        const [x, y] = [at.x - frame.left, at.y - frame.top];
        const [ex, ey] = [box.left - frame.left - 14, box.top - frame.top + 9];
        // Out of the leaf at a slant, then level into the first line of the words.
        const bend = Math.min(ex - 24, x + Math.abs(ey - y) * 0.7 + 26);
        const [path, dot] = el.children;
        path.setAttribute("d", `M${x.toFixed(1)} ${y.toFixed(1)}L${bend.toFixed(1)} ${ey.toFixed(1)}H${ex.toFixed(1)}`);
        dot.setAttribute("cx", x.toFixed(1));
        dot.setAttribute("cy", y.toFixed(1));
        el.toggleAttribute("data-on", ex > x + 40);
      }),
    [id, of, to],
  );
  return (
    <svg ref={svg} className="leader" aria-hidden="true">
      <path fill="none" />
      <circle r="3" />
    </svg>
  );
}

/** How long a question stays: longer when the plant has opened up than when it has shut. */
const STAY = { yes: 6200, no: 4600 };

export function Hero({ chosen, onChoose }: { chosen: number | null; onChoose: (i: number) => void }) {
  const t = useT();
  const calm = useReducedMotion();
  const [touched, setTouched] = useState(false);
  const step = useRef(0);
  const slip = useRef<HTMLDivElement>(null);
  const next = useCallback(() => {
    live.held = false;
    onChoose(TOUR[step.current++ % TOUR.length]);
  }, [onChoose]);
  const yes = chosen !== null && BRANCHES[chosen].named > 0;

  useEffect(() => {
    if (calm || touched) return;
    let timer = 0;
    const again = () => {
      // It waits while you are further down the page or in another tab.
      if (live.where.id === "top" && live.where.turning < 0.2 && !document.hidden) next();
      else timer = window.setTimeout(again, 800);
    };
    timer = window.setTimeout(again, chosen === null ? 3400 : yes ? STAY.yes : STAY.no);
    return () => clearTimeout(timer);
  }, [calm, touched, next, chosen, yes]);

  const branchAt = (x: number, y: number) => stage.drawing?.pick("you", { x, y }) ?? null;
  const names = chosen === null ? null : SHORTLISTS[chosen];

  return (
    <Chapter
      id="top"
      spot={
        <div
          className="pull-area"
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const i = branchAt(e.clientX, e.clientY);
            if (i === null) return;
            live.held = true;
            setTouched(true);
            if (i !== chosen) onChoose(i);
          }}
          onPointerLeave={() => setTouched(false)}
          onClick={(e) => {
            const i = branchAt(e.clientX, e.clientY);
            if (i === null) return;
            live.held = true;
            setTouched(true);
            onChoose(i);
          }}
        />
      }
    >
      <Title words={t("landing.hero.title")}>
        <Spot id="top" branches={LATEST} />
      </Title>
      <div className="hero-low">
        <p className="lead">{t("landing.hero.sub")}</p>
        <NameForm label={t("landing.hero.field")} placeholder={t("landing.hero.placeholder")} cta={t("landing.hero.go")} onName={() => stage.drawing?.gust(0.5)} />
        <Link to="/brands/gajanan_vada_pav" className="link-arrow">
          <span>{t("landing.hero.sample")}</span>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </div>
      <div ref={slip} className="slip" data-says={names ? (yes ? "yes" : "no") : undefined} aria-live={touched ? "polite" : "off"}>
        {chosen !== null && names && (
          <Fragment key={chosen}>
            <p className="slip-by">{t("landing.hero.slip")}</p>
            <p className="slip-q">{EXAMPLE_QUESTIONS[chosen]}</p>
            <p className="slip-by">{t("landing.hero.said", { ai: names.ai })}</p>
            <ol className="slip-names">
              {names.names.map((n) => (
                <li key={n.id}>{n.you ? <mark className="you">{n.name}</mark> : n.name}</li>
              ))}
            </ol>
            {!yes && <p className="slip-not">{t("landing.hero.missing", { name: EXAMPLE_NAME })}</p>}
          </Fragment>
        )}
        <button
          type="button"
          className="link-arrow"
          onClick={() => {
            setTouched(true);
            next();
          }}
        >
          <span>{t("landing.hero.pull")}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="ch-note hero-note">{t("landing.hero.note")}</p>
      <Leader id="top" of={chosen} to={slip} />
    </Chapter>
  );
}

export function Ask() {
  const t = useT();
  const { ai, names } = SHORTLISTS[0];
  const slip = useRef<HTMLDivElement>(null);
  const shown = useLive(() => Math.floor(playedOf("ask") * 8.5));
  const named = names.some((n) => n.you);
  return (
    <Chapter id="ask">
      <h2 className="big">{t("landing.ask.title")}</h2>
      <p className="lead">{t("landing.ask.body")}</p>
      <div ref={slip} className="slip">
        <p className="slip-by">{t("landing.hero.slip")}</p>
        <p className="slip-q">{EXAMPLE_QUESTIONS[0]}</p>
        <p className="slip-by" data-on={shown >= 1}>
          {t("landing.hero.said", { ai })}
        </p>
        <ol className="ranks">
          {names.map((n, i) => (
            <li key={n.id} data-on={shown >= i + 2}>
              <span className="num">{i + 1}</span>
              <span className="ranks-name">{n.name}</span>
              {n.you && <em className="you">{t("landing.ask.you")}</em>}
            </li>
          ))}
          {!named && (
            <li className="is-missing" data-on={shown >= names.length + 2}>
              <span className="num">–</span>
              <span className="ranks-name">{EXAMPLE_NAME}</span>
              <em>{t("landing.ask.missing")}</em>
            </li>
          )}
        </ol>
      </div>
      <p className="ch-after" data-on={shown >= names.length + 3}>
        {t("landing.ask.after")}
      </p>
      <Leader id="ask" of={0} to={slip} />
    </Chapter>
  );
}

/** What the first `n` answers read say: your name, only somebody else's, nobody's. */
const SAID = (() => {
  const sums = [{ you: 0, rival: 0, nobody: 0 }];
  for (const light of READING) sums.push({ ...sums[sums.length - 1], [KINDS[light]]: sums[sums.length - 1][KINDS[light]] + 1 });
  return sums;
})();
/** When each answer is read, by question and place. */
const WHEN = (() => {
  const at = BRANCHES.map(() => [] as number[]);
  READING.forEach((light, k) => (at[SEATS[light].of][SEATS[light].nth] = k));
  return at;
})();

export function Many() {
  const t = useT();
  const read = useLive(() => Math.round(ANSWERS * Math.min(1, Math.max(0, (playedOf("many") - 0.08) / 0.74))));
  const said = SAID[read];
  return (
    <Chapter id="many">
      <h2 className="big">
        {t("landing.many.title")} {t("landing.many.title2", { n: ANSWERS })}
      </h2>
      <p className="lead">{t("landing.many.body", { questions: QUESTIONS, ais: AIS, tries: TRIES })}</p>
      <div className="count">
        <AnswerGrid branches={BRANCHES} isRead={(of, nth) => WHEN[of][nth] < read} />
        <dl className="tally">
          <div>
            <dd>{read}</dd>
            <dt>{t("landing.many.read")}</dt>
          </div>
          <div className="is-you">
            <dd>{said.you}</dd>
            <dt>{t("landing.many.named")}</dt>
          </div>
          <div className="is-rival">
            <dd>{said.rival}</dd>
            <dt>{t("landing.many.others")}</dt>
          </div>
        </dl>
      </div>
      <p className="ch-note">{t("landing.many.foot")}</p>
    </Chapter>
  );
}

const FIELD = (() => {
  const { answers, last } = ILLUSTRATION;
  const rows = RIVALS.map((r) => ({ id: r.id, name: r.name, named: r.named, you: false, fills: buildTree(answers, { labelOf: exampleAi, rival: r.id }).branches.map((p) => p.rival) }));
  const you = { id: "self", name: EXAMPLE_NAME, named: last.counts.named, you: true, fills: LATEST };
  // You in the middle, the tallest right beside you.
  const [a, b, c, d] = rows;
  return [c, b, you, a, d].filter(Boolean);
})();
const TALLEST = Math.max(...FIELD.map((r) => r.named));

export function Rivals() {
  const t = useT();
  const risen = useLive(() => Number(Math.max(smooth(0.35, 1, live.where.next === "rivals" ? live.where.turning : 0), playedOf("rivals") > 0 ? 1 - smooth(0.1, 0.7, live.where.id === "rivals" ? live.where.turning : live.where.id === "many" ? 0 : 1) : 0).toFixed(2)));
  return (
    <Chapter id="rivals" spot={null}>
      <h2 className="big">{t("landing.rivals.title")}</h2>
      <p className="lead">{t("landing.rivals.body", { n: ANSWERS })}</p>
      <ol className="garden">
        {FIELD.map((r, i) => (
          <li key={r.id} className={r.you ? "is-you" : undefined} style={{ "--tall": (r.named / TALLEST).toFixed(3) } as CSSProperties}>
            {r.you ? <Spot id="rivals" branches={LATEST} /> : <RivalTree id={r.id} className="spot" fills={r.fills} risen={risen} age={0.36 + 0.3 * (r.named / TALLEST)} stands depth={[-0.9, 0.3, 0, -0.5, 0.2][i]} />}
            <p className="garden-name">
              <b>{r.name}</b>
              <span className="num">{t("landing.rivals.row", { n: r.named, total: ANSWERS })}</span>
            </p>
          </li>
        ))}
      </ol>
    </Chapter>
  );
}

const PAGES = ["reviews", "lists", "site", "maps", "blogs"] as const;

export function Roots() {
  const t = useT();
  const list = useRef<HTMLUListElement>(null);
  const ground = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const at = (el: Element | null | undefined) => {
      const b = el?.getBoundingClientRect();
      return b && b.width ? { x: b.left + b.width / 2, y: b.top + 6 } : null;
    };
    // The roots to the left leave the trunk on the left.
    const foot = (i: number) => {
      const b = ground.current?.closest(".pin")?.querySelector(".spot")?.getBoundingClientRect();
      return b?.width ? { x: b.left + b.width * (0.5 + 0.02 * (i - 2)), y: b.bottom } : null;
    };
    stage.soil(() => {
      const b = ground.current?.getBoundingClientRect();
      return b && b.top < window.innerHeight * 1.2 && b.bottom > -40 ? { top: b.top, bottom: b.bottom } : null;
    });
    const stop = onTick(() => {
      const near = live.where.id === "roots" || live.where.next === "roots";
      PAGES.forEach((p, i) => {
        if (!near) return stage.root(`root-${p}`, null);
        const grown = live.where.id === "roots" ? smooth(0.02 + i * 0.07, 0.4 + i * 0.07, live.where.played) : 0;
        stage.root(`root-${p}`, { from: () => foot(i), to: () => at(list.current?.children[i]), hold: 34, grown: Math.max(0.02, grown), lit: false, side: "top" });
      });
    });
    return () => {
      stop();
      stage.soil(null);
      for (const p of PAGES) stage.root(`root-${p}`, null);
    };
  }, []);

  const shown = useLive(() => Math.floor(playedOf("roots") * 9));
  return (
    <Chapter id="roots">
      <h2 className="big">{t("landing.roots.title")}</h2>
      <p className="lead">{t("landing.roots.body")}</p>
      <div ref={ground} className="ground">
        <ul ref={list} className="pages">
          {PAGES.map((p, i) => (
            <li key={p} className={p === "site" ? "is-gold" : undefined} data-on={shown >= i + 2}>
              {t(`landing.roots.${p}`)}
            </li>
          ))}
        </ul>
      </div>
    </Chapter>
  );
}

export function Fix() {
  const t = useT();
  const [choice, setChoice] = useState<"used" | "skipped" | null>(null);
  return (
    <Chapter id="fix">
      <h2 className="big">
        {t("landing.fix.title")} {t("landing.fix.title2")}
      </h2>
      <p className="lead">{t("landing.fix.body")}</p>
      <div className="draft plate">
        <p className="slip-by">{t("landing.fix.where")}</p>
        <p className="draft-q">{EXAMPLE_QUESTIONS[0]}</p>
        <h3>{t("landing.fix.draft.title")}</h3>
        <p>{t("landing.fix.draft.body", { name: EXAMPLE_NAME })}</p>
        <div className="draft-actions" aria-live="polite">
          {choice === null ? (
            <>
              <button type="button" className="btn btn-primary" onClick={() => setChoice("used")}>
                {t("landing.fix.use")}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setChoice("skipped")}>
                {t("landing.fix.skip")}
              </button>
            </>
          ) : (
            <>
              <p>{t(`landing.fix.${choice}`)}</p>
              <button type="button" className="btn btn-small" onClick={() => setChoice(null)}>
                {t("landing.fix.undo")}
              </button>
            </>
          )}
        </div>
      </div>
    </Chapter>
  );
}

/** The top of the scale the five checks are drawn on: room for the highest range, and no more. */
const SCALE = Math.ceil(Math.max(...CHECK_SCORES.map((c) => c.range?.[1] ?? c.score)) / 10) * 10;

export function Again() {
  const t = useT();
  const total = CHECK_SCORES.length;
  const check = useLive(() => checkAt(playedOf("again"), total));
  const now = CHECK_SCORES[check];
  const first = CHECK_SCORES[0];
  // The score counts up to the check being shown.
  const [score, setScore] = useState(now.score);
  useEffect(() => onTick((_, dt) => setScore((s) => (Math.abs(now.score - s) < 0.05 ? now.score : s + (now.score - s) * (1 - Math.exp(-dt * 7))))), [now.score]);
  const apart = !!now.range && !!first.range && now.range[0] > first.range[1];
  const fills = useMemo(() => FILLS[check], [check]);
  return (
    <Chapter id="again" spot={<Spot id="again" branches={fills} />}>
      <h2 className="big">{t("landing.again.title")}</h2>
      <p className="lead">{t("landing.again.body")}</p>
      <div className="readout">
        <p className="readout-score">
          <b>{shownScore(score)}</b>
          <span>
            {t("landing.again.score")}
            {now.range && <i>{t("landing.again.range", { lo: Math.round(now.range[0]), hi: Math.round(now.range[1]) })}</i>}
          </span>
        </p>
        <div className="days" style={{ "--was": (first.range?.[1] ?? 0) / SCALE } as CSSProperties}>
          {CHECK_SCORES.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === check}
              aria-label={t("landing.again.jump", { n: i + 1 })}
              style={{ "--lo": (c.range?.[0] ?? c.score) / SCALE, "--hi": (c.range?.[1] ?? c.score) / SCALE, "--at": c.score / SCALE } as CSSProperties}
              onClick={() => goTo("again", 0.05 + ((i + 0.5) / total) * 0.8)}
            >
              <span>{i + 1}</span>
            </button>
          ))}
        </div>
        <p className="readout-verdict" aria-live="polite">
          {t(check === 0 ? "landing.again.first" : apart ? "landing.again.apart" : "landing.again.overlap")}
        </p>
      </div>
    </Chapter>
  );
}

export function End() {
  const t = useT();
  return (
    <Chapter id="end">
      <h2 className="display">{t("landing.end.title")}</h2>
      <p className="lead">{t("landing.end.body")}</p>
      <div onInput={() => stage.drawing?.gust(0.7)}>
        <NameForm label={t("landing.hero.field")} placeholder={t("landing.hero.placeholder")} cta={t("landing.hero.go")} />
      </div>
      <p className="ch-note">{t("landing.end.more")}</p>
    </Chapter>
  );
}

export { NAMED };
