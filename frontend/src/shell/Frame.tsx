// The frame around every app page: the menu on the wall, the page, and tabs along the bottom of a phone. The wall takes
// the colour of the part you are in.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { stage } from "../tree/stage";
import { useT } from "../i18n";
import { Bar } from "./Bar";
import { TabBar } from "./ModuleNav";
import { isWide, paperOf } from "./paths";
import "../styles/pages.css";

export interface FrameBrand {
  brandKey: string;
  name: string;
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function Offline() {
  const t = useT();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  return (
    <div role="status" className="offline">
      {!online && <p>{t("app.state.offline")}</p>}
    </div>
  );
}

export function Frame({ brand, children }: { brand?: FrameBrand | null; children: ReactNode }) {
  const { pathname } = useLocation();
  const wide = isWide(pathname);
  useLayoutEffect(() => stage.paper(paperOf(pathname)), [pathname]);
  // From a page that uses the whole wall, the sheet slides in; from one sheet to the next only the words change.
  const before = useRef<boolean | null>(null);
  const arriving = before.current !== null && before.current !== wide;
  useLayoutEffect(() => {
    before.current = wide;
  }, [wide]);
  return (
    <div className={`frame${wide ? " is-wide" : ""}${arriving ? " is-arriving" : ""}`}>
      <Bar brand={brand} />
      <Offline />
      <main className="frame-main" id="main" tabIndex={-1}>
        {children}
      </main>
      {brand && <TabBar brandKey={brand.brandKey} />}
    </div>
  );
}
