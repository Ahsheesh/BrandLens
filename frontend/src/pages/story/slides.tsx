// What the story says and what the tree does while it says it: asleep at night, then every answer comes in as a pale light,
// then the branches that lit up, the rivals, the gaps, the next steps and how sure we are. Every word and number comes
// from the check.
import type { ReactNode } from "react";
import type { Observation, Snapshot } from "../../api/types";
import { asQuestion } from "../../brand/describe";
import { evidenceOf, missedQuestions } from "../../brand/view";
import type { CheckView, Rival } from "../../brand/view";
import { actionTitle } from "../../components/dashboard/actions";
import { humanizeId } from "../../components/dashboard/helpers";
import { POSES } from "../../tree/looks";
import { blankTree, buildTree, treeCounts, branchesFor } from "../../tree/model";
import type { TreeModel } from "../../tree/model";
import type { Paper, Pose } from "../../tree/stage";
import { T } from "../../i18n";
import type { Formatter, TFunction } from "../../i18n";

export type SlideId = "open" | "asked" | "you" | "rivals" | "missed" | "next" | "sure";

export interface Slide {
  id: SlideId;
  paper: Paper;
  title: string;
  /** The title as it is set on the wall, when that is more than plain words. */
  heading?: ReactNode;
  body: ReactNode;
  model: TreeModel;
  pose: Pose;
  highlight?: ReadonlySet<number>;
  hoped?: ReadonlySet<number>;
}

/** The three rivals named most, each with their own tree. */
export interface Neighbour extends Rival {
  fills: number[];
}

export function neighbours(view: CheckView, answers: Observation[], snapshot: Snapshot, labelOf: (id: string) => string): Neighbour[] {
  return [...view.rivals]
    .filter((r) => r.named > 0)
    .sort((a, b) => b.named - a.named)
    .slice(0, 3)
    .map((r) => ({ ...r, fills: buildTree(answers, { labelOf, metrics: snapshot.metrics_v2, rival: r.id }).branches.map((p) => p.rival) }));
}

export function slidesOf({ snapshot, view, rivals, brandName, t, fmt, list }: {
  snapshot: Snapshot;
  view: CheckView;
  rivals: Neighbour[];
  brandName: string;
  t: TFunction;
  fmt: Formatter;
  list: (items: string[]) => string;
}): Slide[] {
  const { model } = view;
  const counts = treeCounts(model);
  const every = new Set(model.branches.map((_, i) => i));
  const missed = missedQuestions(model).slice(0, 3);
  const names = snapshot.entities ?? {};
  const fixes = new Map<string, string[]>();
  for (const r of snapshot.recommendations ?? []) {
    const rival = snapshot.gaps.find((g) => g.gap_id === r.gap_id)?.detail?.competitor_id;
    const id = typeof rival === "string" ? rival : null;
    const title = actionTitle(r.action, id ? (names[id] ?? humanizeId(id)) : null, t);
    if (!fixes.has(title) && fixes.size < 3) fixes.set(title, evidenceOf(snapshot, r));
  }
  const practice = !!snapshot.data_origin && snapshot.data_origin !== "live";
  const about = branchesFor(model, [...fixes.values()].flat());
  const score = view.score === null ? "–" : fmt.number(Number(view.score.toFixed(view.score < 10 ? 1 : 0)));

  const you = { brand: brandName, named: fmt.number(counts.named), answers: fmt.number(counts.answers) };
  const yourTitle = counts.named ? "story.you.title" : "story.you.none";

  const page = (id: SlideId, paper: Paper, title: string, body: ReactNode, more: Partial<Slide> = {}): Slide => ({ id, paper, title, body, model, pose: POSES.opposite, ...more });
  return [
    page("open", "night", t("story.open.title"), <p>{t("story.open.body", { brand: brandName, date: fmt.date(snapshot.collection_completed_at) })}</p>, { model: blankTree(model.branches.length) }),
    page(
      "asked",
      "slate",
      t("story.asked.title", { questions: fmt.number(counts.questions) }),
      <p>
        {practice ? t("story.asked.practice", { answers: fmt.number(counts.answers) }) : t("story.asked.body", { ais: list(model.ais.map((a) => a.label)), answers: fmt.number(counts.answers) })} {t("story.asked.key")}
      </p>,
      // Every answer is in, and nobody has looked at one yet.
      { model: { ...model, branches: model.branches.map((p) => ({ ...p, fill: 0, heard: 1, answers: [] })) }, hoped: every, pose: POSES.close },
    ),
    page("you", "forest", t(yourTitle, you).replaceAll("**", ""), <p>{t(counts.named ? "story.you.body" : "story.you.noneBody")}</p>, { heading: <T k={yourTitle} vars={you} /> }),
    page("rivals", "coal", t("story.rivals.title"), <p>{t(rivals.length ? "story.rivals.body" : "story.rivals.none")}</p>),
    page(
      "missed",
      "moss",
      t(missed.length ? "story.missed.title" : "story.missed.none"),
      missed.length > 0 && (
        <ul className="story-slips">
          {missed.map((m) => (
            <li key={m.index}>{asQuestion(m.text)}</li>
          ))}
        </ul>
      ),
      { highlight: new Set(missed.map((m) => m.index)) },
    ),
    page(
      "next",
      "umber",
      t(fixes.size ? "story.next.title" : "story.next.none"),
      fixes.size > 0 && (
        <ol className="story-steps">
          {[...fixes.keys()].map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ol>
      ),
      // The branches these fixes are about, unless that is all of them.
      { highlight: about.size < model.branches.length ? about : undefined },
    ),
    page(
      "sure",
      "forest",
      t("story.sure.title", { score }),
      <p>
        {view.range ? t("story.sure.body", { lo: fmt.number(Math.round(view.range[0])), hi: fmt.number(Math.round(view.range[1])) }) : t("story.sure.noRange")} {t("story.sure.why")}
      </p>,
    ),
  ];
}
