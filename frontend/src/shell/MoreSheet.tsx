import { ChartNoAxesColumn, House, Languages, LayoutGrid, Moon, Settings } from "lucide-react";
import { Link } from "react-router-dom";
import { Sheet } from "../components/Sheet";
import { useT } from "../i18n";
import { useAnalytical, useLanguageAction, useSettingsLink, useThemeAction } from "./tools";

/** The phone's version of the tools: every one named, with its value beside it. */
export function MoreSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const theme = useThemeAction();
  const lang = useLanguageAction();
  const view = useAnalytical();
  const settings = useSettingsLink();
  return (
    <Sheet title={t("app.tools.title")} onClose={onClose}>
      <ul className="rows more-list">
        <li>
          <button type="button" className="row" onClick={theme.press}>
            <Moon size={19} aria-hidden="true" />
            <span>{t("app.tools.theme")}</span>
            <span className="row-value">{t("app.tools.dark")}</span>
          </button>
        </li>
        <li>
          <button type="button" className="row" onClick={lang.cycle} aria-label={lang.label}>
            <Languages size={19} aria-hidden="true" />
            <span>{t("app.tools.language")}</span>
            <span className="row-value">{lang.current.label}</span>
          </button>
        </li>
        <li>
          <button type="button" role="switch" aria-checked={view.on} className="row" onClick={view.toggle}>
            <ChartNoAxesColumn size={19} aria-hidden="true" />
            <span>{t("app.tools.analytical")}</span>
            <span className="row-value">{t(view.on ? "app.tools.on" : "app.tools.off")}</span>
          </button>
        </li>
        <li>
          <Link to={settings.to} state={settings.state} className="row" onClick={onClose}>
            <Settings size={19} aria-hidden="true" />
            <span>{settings.label}</span>
          </Link>
        </li>
        <li>
          <Link to="/app" className="row" onClick={onClose}>
            <LayoutGrid size={19} aria-hidden="true" />
            <span>{t("app.nav.allBrands")}</span>
          </Link>
        </li>
        <li>
          <Link to="/" className="row" onClick={onClose}>
            <House size={19} aria-hidden="true" />
            <span>{t("app.nav.landing")}</span>
          </Link>
        </li>
      </ul>
    </Sheet>
  );
}
