import { CircleDashed, FlaskConical, History, PencilLine, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QuestionSet, Snapshot } from "../../api/types";
import { useT } from "../../i18n";
import { brandPath } from "../../shell/paths";
import { useListFormat } from "./helpers";

// Below this many scored questions the score swings a lot from one check to the next.
const THIN_QUESTION_SET = 10;

interface Note {
  id: string;
  icon: ReactNode;
  text: string;
  to?: string;
  action?: string;
}

/** How far to trust this result: the most important note in one line, any others folded under it. */
export function HonestyBanners({
  snapshot,
  questions,
  brandKey,
  labelOf,
}: {
  snapshot: Snapshot | null;
  questions: QuestionSet | null;
  brandKey: string;
  labelOf: (id: string) => string;
}) {
  const t = useT();
  const list = useListFormat();
  const id = useId();
  const [open, setOpen] = useState(false);
  const missing = snapshot?.admission?.missing_providers ?? [];
  const partial = !!snapshot && (snapshot.status === "partial" || missing.length > 0);
  const changed =
    !!questions?.content_hash && !!snapshot?.query_set_content_hash && questions.content_hash !== snapshot.query_set_content_hash;
  const scored = questions?.scored_count;
  const again = { to: brandPath(brandKey, "check"), action: t("dashboard.banner.askAgain") };
  const size = { size: 16, "aria-hidden": true } as const;

  // In order of how much each one changes what the score means.
  const notes: Note[] = [];
  if (snapshot?.data_origin === "synthetic") {
    notes.push({ id: "practice", icon: <FlaskConical {...size} />, text: t("dashboard.banner.synthetic"), to: "/settings", action: t("dashboard.banner.synthetic.action") });
  }
  if (snapshot?.data_origin === "replay") {
    notes.push({ id: "replay", icon: <History {...size} />, text: t("dashboard.banner.replay"), ...again });
  }
  if (partial) {
    const text = missing.length > 0 ? t.n("dashboard.banner.partial", missing.length, { ais: list(missing.map(labelOf)) }) : t("dashboard.banner.partialUnknown");
    notes.push({ id: "partial", icon: <TriangleAlert {...size} />, text, ...again });
  }
  if (changed) notes.push({ id: "changed", icon: <PencilLine {...size} />, text: t("dashboard.banner.questionsChanged"), ...again });
  if (typeof scored === "number" && scored < THIN_QUESTION_SET) {
    notes.push({
      id: "thin",
      icon: <CircleDashed {...size} />,
      text: t.n("dashboard.banner.thin", scored),
      to: `${brandPath(brandKey, "details")}#questions`,
      action: t("dashboard.banner.thinLink"),
    });
  }
  if (notes.length === 0) return null;

  const rest = notes.length - 1;
  return (
    <div className="notes dash-banners">
      <ul id={id}>
        {(open ? notes : notes.slice(0, 1)).map((n) => (
          <li key={n.id} className="note">
            {n.icon}
            <p>
              {/* Anything not asked today keeps the practice chip in sight. */}
              {(n.id === "practice" || n.id === "replay") && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
              <span className="note-text">{n.text}</span>
              {n.to && (
                <Link className="link-arrow" to={n.to}>
                  <span>{n.action}</span>
                </Link>
              )}
            </p>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="notes-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
          {open ? t("dashboard.banner.less") : t.n("dashboard.banner.more", rest)}
        </button>
      )}
    </div>
  );
}
