// Which AIs answer today, and the three steps that connect each of the others. Keys go in a file on the server, never
// into this page.
import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { getProviderUsage } from "../../api/client";
import type { ProviderInfo, ProviderUsage } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { useListFormat } from "../../components/dashboard/helpers";
import { EmptyState } from "../../components/EmptyState";
import { toast } from "../../components/Toaster";
import { Collapse } from "../../components/ui/Collapse";
import { DisclosureMark } from "../../components/ui/DisclosureMark";
import { FlatTree } from "../../tree/FlatTree";
import type { BranchLook } from "../../tree/stage";
import { T, useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { AI_SETUP, foldAt } from "./aiSetup";

const OFFLINE_IDS = new Set(["synthetic", "replay"]);
const NONE: ProviderUsage[] = [];
const tree = (lit: number) => Array.from({ length: 9 }, (): BranchLook => ({ lit, whose: 0, focus: 0, shed: 0, hope: 0, heard: 0 }));
/** Lit, or still dark: the same as its branch on the wall. */
const ON = tree(1);
const OFF = tree(0);

function CopyLine({ line }: { line: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  const copy = () => {
    // Plain http (a home network) has no clipboard; the line stays selectable.
    const write = navigator.clipboard?.writeText(line) ?? Promise.reject(new Error("no clipboard"));
    write.then(
      () => {
        setDone(true);
        toast(t("pages.ais.copied"));
        window.setTimeout(() => setDone(false), 2000);
      },
      () => toast(t("pages.ais.copyFailed")),
    );
  };
  return (
    <span className="key-line">
      <code translate="no">{line}</code>
      <button type="button" className="icon-btn" aria-label={t("pages.ais.copyAria", { line })} onClick={copy}>
        {done ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** Today's requests against the published free limit, as a quiet bar and the same in words. */
function Today({ u }: { u: ProviderUsage }) {
  const t = useT();
  const fmt = useFormat();
  const cap = u.free_tier?.requests_per_day ?? null;
  const words = cap
    ? t("pages.ais.usage.today", { calls: fmt.number(u.calls_today), cap: fmt.number(cap) })
    : t("pages.ais.usage.todayNoCap", { calls: fmt.number(u.calls_today) });
  const share = cap ? Math.min(1, u.calls_today / cap) : null;
  return (
    <div className={`plug-today${share !== null && share >= 0.8 ? " is-high" : ""}`}>
      {share !== null && (
        <span className="plug-bar" aria-hidden="true">
          <i style={{ transform: `scaleX(${share})` }} />
        </span>
      )}
      <span>{words}</span>
    </div>
  );
}

function Plug({ p, usage, open, onToggle }: { p: ProviderInfo; usage?: ProviderUsage; open: boolean; onToggle: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const id = useId();
  const setup = AI_SETUP[p.provider_id];
  return (
    <li className={`plug${p.configured ? " is-on" : ""}`} data-ai={p.provider_id}>
      <h3>
        <button type="button" className="plug-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <FlatTree branches={p.configured ? ON : OFF} />
          <span className="plug-name">
            {p.label || p.provider_id}
            <span>{t(p.configured ? "pages.ais.connected" : "pages.ais.notSetUp")}</span>
          </span>
          <DisclosureMark open={open} />
        </button>
      </h3>
      {usage && (p.configured || usage.calls_today > 0) && <Today u={usage} />}
      {usage && usage.truncated > 0 && (
        <p className="alert alert-warn small">{t("pages.ais.usage.truncated", { n: fmt.number(usage.truncated), of: fmt.number(usage.calls - usage.failed) })}</p>
      )}
      <Collapse open={open} id={id}>
        <div className="plug-body">
          {!setup ? (
            <p>{t("pages.ais.askToSetUp")}</p>
          ) : p.configured ? (
            <p>
              <T k="pages.ais.disconnectHow" vars={{ names: setup.lines.map((l) => l.split("=")[0]).join(", ") }} />
            </p>
          ) : (
            <ol className="numbered">
              <li>
                {setup.url ? (
                  <>
                    <p>{t("pages.ais.step.get", { place: setup.place ?? "" })}</p>
                    <a className="btn btn-small" href={setup.url} target="_blank" rel="noreferrer">
                      {t("pages.ais.step.open", { place: setup.place ?? "" })}
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  </>
                ) : (
                  <p>{t("pages.ais.step.own")}</p>
                )}
              </li>
              <li>
                <p>
                  <T k={setup.url ? "pages.ais.step.paste" : "pages.ais.step.address"} />
                </p>
                {setup.lines.map((l) => (
                  <CopyLine key={l} line={l} />
                ))}
              </li>
              <li>
                <p>{t("pages.ais.step.restart")}</p>
              </li>
            </ol>
          )}
          <Details>
            <p className="small muted">
              <code translate="no">{p.provider_id}</code>
              {p.model && <> · {t("pages.ais.model", { model: p.model })}</>}
              {usage?.free_tier && <span lang="en"> · {usage.free_tier.note}</span>}
            </p>
          </Details>
        </div>
      </Collapse>
    </li>
  );
}

/** The sums behind the bars, from this app's own records. */
function UsageTable({ rows }: { rows: ProviderUsage[] }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <div className="card plug-usage">
      <h3>{t("pages.ais.usage.title")}</h3>
      <p>{t("pages.ais.usage.lede")}</p>
      {rows.length === 0 ? (
        <p>{t("pages.ais.usage.empty")}</p>
      ) : (
        <ul className="lines">
          {rows.map((u) => (
            <li key={u.provider_id}>
              <b>{u.label}</b>
              <p>{t("pages.ais.usage.total", { calls: fmt.number(u.calls), runs: fmt.number(u.runs) })}</p>
              {u.failed > 0 && <p>{t("pages.ais.usage.failed", { n: fmt.number(u.failed) })}</p>}
              {u.free_tier?.tokens_per_day != null && (
                <p>{t("pages.ais.usage.tokensToday", { tokens: fmt.number(u.tokens_today), cap: fmt.number(u.free_tier.tokens_per_day) })}</p>
              )}
              {u.tokens_known_runs > 0 && (
                <p>
                  {t("pages.ais.usage.tokens", { tokens: fmt.number(u.total_tokens), prompt: fmt.number(u.prompt_tokens), answer: fmt.number(u.completion_tokens) })}
                  {u.tokens_known_runs < u.runs && <> {t("pages.ais.usage.tokensPartial", { known: fmt.number(u.tokens_known_runs), runs: fmt.number(u.runs) })}</>}
                </p>
              )}
              {u.cost_usd !== null && <p>{t("pages.ais.usage.cost", { cost: fmt.usd(u.cost_usd), n: fmt.number(u.priced_answers) })}</p>}
              {u.image_calls > 0 && <p>{t("pages.ais.usage.images", { n: fmt.number(u.image_calls) })}</p>}
              {u.avg_latency_ms !== null && <p>{t("pages.ais.usage.latency", { s: fmt.number(u.avg_latency_ms / 1000, 1) })}</p>}
              {u.last_used_at && <p>{t("pages.ais.usage.lastUsed", { when: fmt.relativeTime(u.last_used_at) })}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">{t("pages.ais.usage.countNote")}</p>
    </div>
  );
}

/** Every AI that can be asked, with today's use of each. `opened` is the one just pressed on the tree. */
export function Connections({ status, error, ais, opened }: { status: "loading" | "error" | "ready"; error: unknown; ais: ProviderInfo[]; opened: { id: string } | null }) {
  const t = useT();
  const list = useListFormat();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const usage = useAsync(getProviderUsage, []);
  const rows = usage.status === "ready" ? usage.data.filter((u) => !OFFLINE_IDS.has(u.provider_id)) : NONE;
  const [all, setAll] = useState(false);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const on = ais.filter((p) => p.configured);
  const fold = foldAt(ais);

  // A branch was pressed: unfold its AI and bring it into view.
  const [handled, setHandled] = useState(opened);
  if (opened !== handled) {
    setHandled(opened);
    if (opened) {
      setToggled((was) => ({ ...was, [opened.id]: true }));
      if (ais.findIndex((a) => a.provider_id === opened.id) >= fold) setAll(true);
    }
  }
  useEffect(() => {
    if (!opened) return;
    const head = box.current?.querySelector<HTMLElement>(`[data-ai="${CSS.escape(opened.id)}"] .plug-head`);
    head?.focus({ preventScroll: true });
    head?.scrollIntoView({ block: "center" });
  }, [opened]);

  if (status === "loading") {
    return (
      <p className="status" role="status">
        {t("pages.ais.loading")}
      </p>
    );
  }
  if (status === "error") {
    return (
      <EmptyState compact as="p" icon="error" tone="error" role="alert" title={t("pages.ais.loadError")}>
        <Details>
          <p className="small muted">{error instanceof Error ? error.message : String(error)}</p>
        </Details>
      </EmptyState>
    );
  }

  const row = (p: ProviderInfo, i: number) => {
    // With nothing connected, the first recipe is already open.
    const open = toggled[p.provider_id] ?? (on.length === 0 && i === 0);
    return <Plug key={p.provider_id} p={p} usage={rows.find((u) => u.provider_id === p.provider_id)} open={open} onToggle={() => setToggled((was) => ({ ...was, [p.provider_id]: !open }))} />;
  };
  return (
    <div ref={box} className="plugs">
      <p className="plugs-now">{on.length === 0 ? t("pages.ais.noneConnected") : t.n("pages.ais.answering", on.length, { ais: list(on.map((p) => p.label || p.provider_id)) })}</p>
      <ul>{ais.slice(0, fold).map(row)}</ul>
      {fold < ais.length && (
        <>
          <Collapse open={all} id={id}>
            <ul>{ais.slice(fold).map((p, i) => row(p, fold + i))}</ul>
          </Collapse>
          <button type="button" className="btn btn-small" aria-expanded={all} aria-controls={id} onClick={() => setAll((v) => !v)}>
            {all ? t("pages.ais.fewer") : t.n("pages.ais.more", ais.length - fold)}
          </button>
        </>
      )}
      <p className="small muted">{t("pages.ais.keysNote")}</p>
      {usage.status === "error" && <p className="small muted">{t("pages.ais.usage.loadError")}</p>}
      <Details>{usage.status === "ready" && <UsageTable rows={rows} />}</Details>
    </div>
  );
}
