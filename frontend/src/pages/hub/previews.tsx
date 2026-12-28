// What each module card says at a glance: a few lines of a ledger, a label on the left and what is true now on the right.
import type { CSSProperties, ReactNode } from "react";
import { useAsync } from "../../api/useAsync";
import type { BriefChange, WeeklyBrief } from "../../api/types";
import { scoreOf, shownScore } from "../../brand/view";
import type { CheckView } from "../../brand/view";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useBrandData } from "../brand/BrandContext";
import { getAccountsSafe, getFactsSafe, getScheduleSafe } from "./load";
import { setupSteps } from "./setup";

/** Beside the card's title: how much of it there is. */
const Scope = ({ children }: { children: ReactNode }) => <p className="module-scope num">{children}</p>;

export function DetailsPreview() {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, profile, questions } = useBrandData();
  const about = useAsync(async () => {
    const [facts, accounts, schedule] = await Promise.all([getFactsSafe(brandKey), getAccountsSafe(brandKey), getScheduleSafe(brandKey)]);
    return { facts, accounts, schedule };
  }, [brandKey]);
  const extra = about.status === "ready" ? about.data : { facts: null, accounts: null, schedule: null };
  const steps = setupSteps({ profile, questions, ...extra });
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  const where = profile?.cities.join(", ");
  const what = profile?.category && profile.category[0].toUpperCase() + profile.category.slice(1);
  return (
    <>
      <Scope>{t("hub.details.count", { done, total: steps.length })}</Scope>
      <ul className="rows">
        {what && (
          <li>
            <span>{t("hub.details.sells")}</span>
            <b>{where ? t("hub.details.sellsWhere", { what, where }) : what}</b>
          </li>
        )}
        <li>
          <span>{t("hub.details.questions")}</span>
          <b className="num">{fmt.number(questions?.scored_count ?? 0)}</b>
        </li>
        <li>
          <span>{t("hub.details.rivals")}</span>
          <b className="num">{fmt.number(profile?.competitors.length ?? 0)}</b>
        </li>
        {/* What is still missing comes last, in the colour of a next step. */}
        {about.status !== "loading" && (
          <li className={next && "is-next"}>
            <span>{next ? t(`hub.details.next.${next.step}`) : t("hub.details.all")}</span>
            {next && <b>{t("hub.details.add")}</b>}
          </li>
        )}
      </ul>
    </>
  );
}

/** Only what the figures can carry; a lean one way or the other is not news yet. */
const MOVED: Partial<Record<string, MessageKey>> = {
  rose_after: "hub.analysis.rose",
  fell_after: "hub.analysis.fell",
  no_detectable_change: "hub.analysis.steady",
};

const visibilityOf = (brief: WeeklyBrief | null) => brief?.changed.find((c): c is Extract<BriefChange, { kind: "visibility" }> => c.kind === "visibility");

/** The last few checks side by side: where the score was, and how sure of it we were. */
function Checks({ of }: { of: { score: number; range: [number, number] | null }[] }) {
  const top = Math.max(8, ...of.map((c) => c.range?.[1] ?? c.score)) * 1.08;
  return (
    <span className="checks" style={{ "--n": of.length } as CSSProperties} aria-hidden="true">
      {of.map((c, i) => (
        <i key={i} style={{ "--at": c.score / top, "--lo": (c.range?.[0] ?? c.score) / top, "--hi": (c.range?.[1] ?? c.score) / top } as CSSProperties} />
      ))}
    </span>
  );
}

export function AnalysisPreview({ brief }: { brief: WeeklyBrief | null }) {
  const t = useT();
  const fmt = useFormat();
  const { latest, history } = useBrandData();
  const { score, range } = scoreOf(latest);
  if (score === null) return <p className="module-note">{t("hub.analysis.empty")}</p>;
  const checks = history.flatMap((s) => {
    const { score: then, range: sure } = scoreOf(s);
    return then === null ? [] : [{ score: then, range: sure }];
  });
  const moved = visibilityOf(brief);
  const said = moved && MOVED[moved.verdict];
  return (
    <>
      <Scope>{t.n("hub.analysis.checks", history.length)}</Scope>
      <div className="module-score">
        <b className="num">{fmt.number(shownScore(score))}</b>
        <p>
          {t("app.score.outOf")}
          <br />
          {range ? t("app.score.range", { lo: fmt.number(Math.round(range[0])), hi: fmt.number(Math.round(range[1])) }) : t("app.score.noRange")}
        </p>
        <Checks of={checks.slice(-7)} />
      </div>
      {moved && said && <p className="module-note">{t(said, { date: fmt.date(moved.from_at) })}</p>}
    </>
  );
}

export function RivalsPreview({ view }: { view: CheckView | null }) {
  const t = useT();
  const fmt = useFormat();
  const { profile } = useBrandData();
  if (!view) {
    const n = profile?.competitors.length ?? 0;
    return <p className="module-note">{n ? t.n("hub.rivals.watching", n) : t("hub.rivals.empty")}</p>;
  }
  const rows = [...view.rivals].sort((a, b) => b.named - a.named).slice(0, 3).map((r) => ({ id: r.id, name: r.name, n: r.named, you: false }));
  rows.push({ id: "you", name: t("hub.rivals.you"), n: view.counts.named, you: true });
  rows.sort((a, b) => b.n - a.n);
  const total = Math.max(1, view.counts.answers);
  return (
    <>
      <Scope>{t("hub.rivals.of", { n: fmt.number(view.counts.answers) })}</Scope>
      {/* The line under each name is as long as its share of the answers. */}
      <ol className="rows is-measured">
        {rows.map((r) => (
          <li key={r.id} className={r.you ? "is-you" : undefined} style={{ "--share": r.n / total } as CSSProperties}>
            <span>{r.name}</span>
            <b className="num">{fmt.number(r.n)}</b>
          </li>
        ))}
      </ol>
    </>
  );
}

export function FixesPreview({ ready, titles, waiting, checked }: { /** null: not known yet. */ ready: number | null; /** The first few, most useful first. */ titles: string[]; /** The first one is written and only needs a yes. */ waiting: boolean; checked: boolean }) {
  const t = useT();
  if (!checked) return <p className="module-note">{t("hub.fixes.empty")}</p>;
  if (!ready) return <p className="module-note">{ready === 0 && t("hub.fixes.none")}</p>;
  const [first, ...rest] = titles;
  return (
    <>
      <Scope>{t.n("hub.fixes.ready", ready)}</Scope>
      <div className="module-fix">
        <p className="module-fix-title">{first}</p>
        <p className={waiting ? "is-next" : undefined}>{t(waiting ? "hub.fixes.waiting" : "hub.fixes.first")}</p>
      </div>
      {rest.length > 0 && (
        <ul className="rows">
          {rest.map((title) => (
            <li key={title}>
              <span>{title}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
