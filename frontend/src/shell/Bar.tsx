// The menu, written straight on the wall: where you are, the parts of this business, and the tools. The line under the
// current part fills as you read down its page. The tree leads back to the front page.
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useT } from "../i18n";
import { BrandMenu } from "./BrandMenu";
import type { FrameBrand } from "./Frame";
import { Logo } from "./Logo";
import { ModuleNav } from "./ModuleNav";
import { AnalyticalButton, LanguageButton, MoreButton, SettingsButton, ThemeButton } from "./tools";

function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > window.innerHeight * 0.25);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return scrolled;
}

export function Bar({ brand }: { brand?: FrameBrand | null }) {
  const t = useT();
  const { pathname } = useLocation();
  const scrolled = useScrolled();
  return (
    <header className={`bar bar-app${scrolled ? " is-scrolled" : ""}`}>
      <div className="bar-where">
        <Link to="/" className="bar-logo" aria-label={t("app.nav.landing")} title={t("app.nav.landing")}>
          <Logo />
          {!brand && <span>BrandLens</span>}
        </Link>
        {brand && <BrandMenu brandKey={brand.brandKey} name={brand.name} />}
      </div>
      <div className="bar-tools">
        <span className="tools-full">
          <ThemeButton />
          <LanguageButton />
          <AnalyticalButton />
          <SettingsButton />
        </span>
        <MoreButton />
      </div>
      {brand ? (
        <ModuleNav brandKey={brand.brandKey} />
      ) : (
        <nav className="parts" aria-label={t("app.nav.where")}>
          <Link to="/app" aria-current={pathname === "/app" ? "page" : undefined}>
            <span>{t("app.nav.businesses")}</span>
          </Link>
        </nav>
      )}
    </header>
  );
}
