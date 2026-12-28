// The front page's bar: words for each part of the story, with a line under each that fills as you read it.
import type { MouseEvent } from "react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { onTick } from "../../tree/clock";
import { useT } from "../../i18n";
import { Logo } from "../../shell/Logo";
import { LanguageButton, ThemeButton } from "../../shell/tools";
import type { ChapterId } from "./director";
import { goTo, live, playedOf, useChapter } from "./scroll";

export const PARTS = ["ask", "many", "rivals", "roots", "fix", "again"] as const;
type Part = (typeof PARTS)[number];

/** Part of the way in, where each chapter has done its thing. */
const LANDS: Record<Part, number> = { ask: 0.7, many: 0.86, rivals: 0.6, roots: 0.7, fix: 0.5, again: 0.03 };
export const jump = (id: Part) => (e: MouseEvent) => {
  e.preventDefault();
  goTo(id, LANDS[id]);
};

/** How much of a part has been read, counting the way in. */
function readOf(id: ChapterId): number {
  const { where } = live;
  return Math.min(1, where.next === id && where.id !== id ? 0 : playedOf(id));
}

export function LandingBar() {
  const t = useT();
  const chapter = useChapter();
  const row = useRef<HTMLElement>(null);
  useEffect(
    () =>
      onTick(() => {
        row.current?.querySelectorAll<HTMLElement>("i").forEach((line, i) => {
          line.style.transform = `scaleX(${readOf(PARTS[i]).toFixed(3)})`;
        });
      }),
    [],
  );
  return (
    <header className="bar bar-landing">
      <a href="#top" className="bar-logo" onClick={(e) => (e.preventDefault(), goTo("top"))}>
        <Logo />
        <span>BrandLens</span>
      </a>
      <nav ref={row} className="parts" aria-label={t("landing.nav.label")}>
        {PARTS.map((p) => (
          <a key={p} href={`#${p}`} onClick={jump(p)} aria-current={p === chapter ? "true" : undefined}>
            <span>{t(`landing.nav.${p}`)}</span>
            <i aria-hidden="true" />
          </a>
        ))}
      </nav>
      <div className="bar-tools">
        <ThemeButton />
        <LanguageButton />
        <Link to="/app" className="btn btn-primary bar-go">
          {t("landing.nav.open")}
        </Link>
      </div>
    </header>
  );
}
