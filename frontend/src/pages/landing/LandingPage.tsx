// The front page: one tree stands on it all the way down, and each screen of words makes it do something. The words
// come first; the 3D arrives behind them, and without it every chapter has its own flat tree.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EXAMPLE_NAME } from "../../brand/example";
import { useT } from "../../i18n";
import { Logo } from "../../shell/Logo";
import { Again, Ask, End, Fix, Hero, Many, Rivals, Roots } from "./chapters";
import { jump, LandingBar, PARTS } from "./LandingBar";
import { useScroll } from "./scroll";
import { StoryTree } from "./StoryTree";
import "../../styles/landing.css";

export function LandingPage() {
  const t = useT();
  useScroll();
  const [chosen, setChosen] = useState<number | null>(null);
  const choose = useCallback((i: number) => setChosen(i), []);

  // Fetch the app's first page once this one is at rest, so opening it doesn't wait.
  useEffect(() => {
    const later = setTimeout(() => {
      void import("../../shell/Frame");
      void import("../brands/BrandsPage");
    }, 2500);
    return () => clearTimeout(later);
  }, []);

  return (
    <div className="landing">
      <StoryTree chosen={chosen} />
      <LandingBar />
      <main id="main" tabIndex={-1}>
        <Hero chosen={chosen} onChoose={choose} />
        <Ask />
        <Many />
        <Rivals />
        <Roots />
        <Fix />
        <Again />
        <End />
      </main>
      <footer className="foot on-sheet">
        <div className="foot-words">
          <p className="big">{t("landing.foot.line")}</p>
          <nav aria-label={t("landing.nav.label")}>
            {PARTS.map((p) => (
              <a key={p} href={`#${p}`} onClick={jump(p)}>
                {t(`landing.nav.${p}`)}
              </a>
            ))}
            <Link to="/app">{t("landing.nav.open")}</Link>
          </nav>
        </div>
        <p className="foot-credit">
          <Logo size={26} /> {t("landing.foot.credit", { name: EXAMPLE_NAME })}
        </p>
      </footer>
    </div>
  );
}
