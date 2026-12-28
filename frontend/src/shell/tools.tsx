/* oxlint-disable react/only-export-components -- the buttons and the hooks they share belong together */
// The tools on the wall: look, language, Analytical view, settings. On a phone they move into a sheet, each with its name
// and its current value.
import { ChartNoAxesColumn, Ellipsis, Languages, Moon, Settings } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "../components/Toaster";
import { getT, LANGS, loadLanguage, useLang, useT } from "../i18n";
import { useDetails } from "../settings/details";

const MoreSheet = lazy(() => import("./MoreSheet").then((m) => ({ default: m.MoreSheet })));

/** Dark is the only look for now. The button is already in its place, and says so. */
export function useThemeAction() {
  const t = useT();
  return { press: () => toast(t("app.tools.lightLater")), label: t("app.tools.themeNow") };
}

export function ThemeButton() {
  const { press, label } = useThemeAction();
  return (
    <button type="button" className="icon-btn" onClick={press} aria-label={label} title={label}>
      <Moon size={19} aria-hidden="true" />
    </button>
  );
}

/** English → हिंदी → मराठी → English, confirmed in the new language. */
export function useLanguageAction() {
  const { lang, setLang } = useLang();
  const t = useT();
  const at = Math.max(0, LANGS.findIndex((l) => l.code === lang));
  const current = LANGS[at];
  const next = LANGS[(at + 1) % LANGS.length];
  const cycle = () => {
    // The words arrive first, so the page never shows half of each language.
    void loadLanguage(next.code).then(
      () => {
        setLang(next.code);
        toast(getT(next.code)("app.tools.languageChanged"));
      },
      () => toast(t("common.offline")),
    );
  };
  return { current, cycle, label: t("app.tools.languageNext", { lang: current.label, next: next.label }) };
}

export function LanguageButton() {
  const { current, cycle, label } = useLanguageAction();
  return (
    <button type="button" className="icon-btn lang-btn" onClick={cycle} aria-label={label} title={label}>
      <span className="icon-swap" key={current.code}>
        {current.code === "en" ? <Languages size={19} aria-hidden="true" /> : <span aria-hidden="true">{current.short}</span>}
      </span>
    </button>
  );
}

export function useAnalytical() {
  const t = useT();
  const { showDetails, setShowDetails } = useDetails();
  const toggle = () => {
    setShowDetails(!showDetails);
    // The extra panels are often further down, so say what happened where the user is looking.
    toast(t(showDetails ? "app.tools.analyticalOff" : "app.tools.analyticalOn"));
  };
  return { on: showDetails, toggle };
}

/** Grows into a pill with its name on while the view is on: it is a different way of reading every page. */
export function AnalyticalButton() {
  const t = useT();
  const { on, toggle } = useAnalytical();
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={t("app.tools.analytical")} title={t("app.tools.analyticalHint")} className="icon-btn analytical-btn" onClick={toggle}>
      <ChartNoAxesColumn size={19} aria-hidden="true" />
      <span className="analytical-word" aria-hidden="true">
        <span>{t("app.tools.analytical")}</span>
      </span>
    </button>
  );
}

/** Opens Settings from anywhere; on Settings it goes back to where you came from. */
export function useSettingsLink() {
  const t = useT();
  const { pathname, search, hash, state } = useLocation();
  const open = pathname === "/settings";
  const from = (state as { from?: string } | null)?.from;
  return {
    open,
    to: open ? (from ?? "/app") : "/settings",
    state: open ? undefined : { from: pathname + search + hash },
    label: t(open ? "app.tools.settingsClose" : "app.tools.settings"),
  };
}

export function SettingsButton() {
  const { open, to, state, label } = useSettingsLink();
  return (
    <Link to={to} state={state} className={`icon-btn settings-btn${open ? " is-on" : ""}`} aria-label={label} title={label} aria-current={open ? "page" : undefined}>
      <Settings size={19} aria-hidden="true" />
    </Link>
  );
}

export function MoreButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="icon-btn more-btn" aria-label={t("app.tools.title")} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Ellipsis size={22} aria-hidden="true" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <MoreSheet onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
