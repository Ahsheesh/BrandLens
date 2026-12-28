import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource-variable/anek-latin/standard.css";
import "@fontsource-variable/anek-devanagari/wght.css";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/controls.css";
import "./styles/tree.css";
import "./styles/frame.css";
import App from "./App.tsx";
import { LanguageProvider, loadLanguage, savedLang } from "./i18n";
import { DetailsProvider } from "./settings/details";

const root = createRoot(document.getElementById("root")!);
const show = () =>
  root.render(
    <StrictMode>
      <LanguageProvider>
        <DetailsProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </DetailsProvider>
      </LanguageProvider>
    </StrictMode>,
  );

// The chosen language's words come before the first paint; without them the page is simply in English.
const lang = savedLang();
if (lang === "en") show();
else void loadLanguage(lang).then(show, show);
