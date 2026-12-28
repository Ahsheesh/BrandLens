// The apps this fix has a post for: which one is showing, and at a glance whether it will go.
import { Check, Globe } from "lucide-react";
import { useRef } from "react";
import type { KeyboardEvent } from "react";
import type { ChannelId } from "../../api/types";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { ChannelIcon } from "../accounts/ChannelIcon";
import { appName } from "./appName";

export type ReviewTab = ChannelId | "web";

/** fix: something must be changed. ask: chosen but not connected. on: will go. off: left out. */
export type DockState = "fix" | "ask" | "on" | "off";

const SAY: Record<DockState, MessageKey> = {
  fix: "board.campaign.dock.fix",
  ask: "board.campaign.dock.ask",
  on: "board.campaign.dock.on",
  off: "board.campaign.dock.off",
};

export function AppDock({
  tabs,
  tab,
  stateOf,
  panelId,
  onTab,
}: {
  tabs: ReviewTab[];
  tab: ReviewTab;
  stateOf: (channel: ChannelId) => DockState;
  panelId: string;
  onTab: (tab: ReviewTab) => void;
}) {
  const t = useT();
  const row = useRef<HTMLDivElement>(null);

  const onKey = (e: KeyboardEvent) => {
    const at = tabs.indexOf(tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    onTab(next);
    row.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };

  return (
    <div ref={row} className="apps" role="tablist" aria-label={t("board.campaign.tabs")} onKeyDown={onKey}>
      {tabs.map((x) => {
        const state = x === "web" ? null : stateOf(x);
        return (
          <button
            key={x}
            type="button"
            role="tab"
            data-tab={x}
            data-state={state ?? undefined}
            className="app"
            aria-selected={x === tab}
            aria-controls={panelId}
            tabIndex={x === tab ? 0 : -1}
            onClick={() => onTab(x)}
          >
            {x === "web" ? <Globe size={20} aria-hidden="true" /> : <ChannelIcon channel={x} size={20} />}
            <span className="app-name">{x === "web" ? t("board.campaign.tab.website") : appName(x, t)}</span>
            {state && state !== "off" && (
              <span className="app-mark" aria-hidden="true">
                {state === "on" ? <Check size={12} strokeWidth={3.5} /> : "!"}
              </span>
            )}
            {state && <span className="sr-only">, {t(SAY[state])}</span>}
          </button>
        );
      })}
    </div>
  );
}
