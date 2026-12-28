// The questions we ask AI: switch one off, reword your own, add another. Nothing changes until you save.
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { getObservations, listExperiments, resetQuestions, saveQuestions } from "../../api/client";
import type { QuestionInput, QuestionSet, QuestionSource } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { asQuestion } from "../../brand/describe";
import { useIntentLabel } from "../../format";
import { T, useFormat, useT } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { Details } from "../../settings/details";
import { isActive } from "../experiments/experimentModel";
import { Collapse } from "../ui/Collapse";
import { DisclosureMark } from "../ui/DisclosureMark";
import { SaveBar } from "../ui/SaveBar";

// Unprompted intents a customer can file a new question under (templates.py), plus "custom".
const ADDABLE_INTENTS = [
  "custom",
  "category_discovery",
  "problem_first",
  "alternative_seeking",
  "attribute_constrained",
  "local_contextual",
  "recommendation_seeking",
];

interface Row {
  key: string;
  text: string;
  intent_type: string;
  source: QuestionSource;
  enabled: boolean;
  // Known only for text the server has checked; null for new or edited rows.
  names_brand: boolean | null;
  serverText: string | null;
}

let nextKey = 0;
const newKey = () => `row-${nextKey++}`;

function toRows(set: QuestionSet): Row[] {
  return set.questions.map((q) => ({
    key: newKey(),
    text: q.text,
    intent_type: q.intent_type,
    source: q.source,
    enabled: q.enabled,
    names_brand: q.names_brand,
    serverText: q.text,
  }));
}

function toInputs(rows: Row[]): QuestionInput[] {
  return rows.map((r) => ({
    text: r.text.trim().replace(/\s+/g, " "),
    intent_type: r.intent_type,
    source: r.source,
    enabled: r.enabled,
  }));
}

function namesBrand(r: Row): boolean | null {
  return r.serverText !== null && r.text === r.serverText ? r.names_brand : null;
}

type Hit = { named: number; total: number };

/** Per question text: how many responses in the latest analysis named the brand. */
async function loadHits(brandKey: string, runId: string): Promise<Map<string, Hit>> {
  const { observations } = await getObservations(brandKey, runId);
  const hits = new Map<string, Hit>();
  for (const o of observations) {
    const h = hits.get(o.query_text) ?? { named: 0, total: 0 };
    h.total += 1;
    if ((o.mentions ?? []).some((m) => m.entity_kind === "self")) h.named += 1;
    hits.set(o.query_text, h);
  }
  return hits;
}

const errMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

type Notice = "savedCustom" | "savedDefault" | "resetDone";
type ErrorState = { kind: "duplicate" } | { kind: "save" | "reset"; message: string };

/** One dot per answer to this question in the last check: yellow where it named you. Too many to count are written out. */
function Hits({ hit }: { hit: Hit | undefined }) {
  const t = useT();
  if (!hit?.total) return null;
  const words = t("pages.q.hitTitle", { m: hit.named, n: hit.total });
  return (
    <span className="question-hits" title={words}>
      <span className="sr-only">{words}</span>
      <span aria-hidden="true">
        {hit.total > 6 ? (
          <span className="num">
            {hit.named}/{hit.total}
          </span>
        ) : (
          Array.from({ length: hit.total }, (_, i) => <i key={i} className={`key ${i < hit.named ? "key-you" : "key-nobody"}`} />)
        )}
      </span>
    </span>
  );
}

/**
 * The questions of the next check. `onAsked` hears every change before it is saved, so the tree beside the list can
 * drop or grow a branch straight away. After a save the rest of the app picks up the new set.
 */
export function QuestionEditor({ onAsked }: { onAsked?: (questions: { text: string; enabled: boolean }[]) => void }) {
  const t = useT();
  const fmt = useFormat();
  const intentLabel = useIntentLabel();
  const { brandKey, questions: ctxQuestions, latest, reload } = useBrandData();
  const experiments = useAsync(() => listExperiments(brandKey), [brandKey]);
  const [server, setServer] = useState<QuestionSet | null>(ctxQuestions);
  const [rows, setRows] = useState<Row[]>(() => (ctxQuestions ? toRows(ctxQuestions) : []));
  const [error, setError] = useState<ErrorState | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  // The list as it was before "restore suggested", so that can be undone.
  const [beforeReset, setBeforeReset] = useState<Row[] | null>(null);
  const [newText, setNewText] = useState("");
  const [newIntent, setNewIntent] = useState("custom");
  const [pausedOpen, setPausedOpen] = useState(false);
  const pausedId = useId();

  // Results of the last analysis per question; no snapshot yet (or the fetch failing) just hides
  // the bars, same as the old page.
  const hitsState = useAsync(
    () => (latest ? loadHits(brandKey, latest.run_id) : Promise.resolve(new Map<string, Hit>())),
    [brandKey, latest?.run_id],
  );
  const hits = hitsState.status === "ready" ? hitsState.data : null;

  const dirty = useMemo(
    () => !!server && JSON.stringify(toInputs(rows)) !== JSON.stringify(toInputs(toRows(server))),
    [rows, server],
  );

  // Questions that name you are asked but never counted, so they have no branch.
  useEffect(() => {
    if (server) onAsked?.(rows.filter((r) => namesBrand(r) !== true).map((r) => ({ text: r.text, enabled: r.enabled })));
  }, [rows, server, onAsked]);

  // Warn before leaving the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  // Group by intent in first-seen order; the customer's own questions go last.
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const r of rows) {
      const list = map.get(r.intent_type) ?? [];
      list.push(r);
      map.set(r.intent_type, list);
    }
    const entries = [...map.entries()];
    return [...entries.filter(([k]) => k !== "custom"), ...entries.filter(([k]) => k === "custom")];
  }, [rows]);

  const enabled = rows.filter((r) => r.enabled);
  const unscored = enabled.filter((r) => namesBrand(r) === true).length;
  const unchecked = enabled.filter((r) => namesBrand(r) === null).length;
  const scored = enabled.length - unscored - unchecked;
  const paused = rows.filter((r) => !r.enabled);

  function update(key: string, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setNotice(null);
  }

  const revert = () => {
    if (server) setRows(toRows(server));
    setError(null);
  };

  function remove(key: string) {
    setRows((rs) => rs.filter((r) => r.key !== key));
    setNotice(null);
  }

  function add() {
    const text = newText.trim().replace(/\s+/g, " ");
    if (!text) return;
    if (rows.some((r) => r.text.trim().toLowerCase() === text.toLowerCase())) {
      setError({ kind: "duplicate" });
      return;
    }
    setRows((rs) => [
      ...rs,
      { key: newKey(), text, intent_type: newIntent, source: "custom", enabled: true, names_brand: null, serverText: null },
    ]);
    setNewText("");
    setError(null);
    setNotice(null);
  }

  async function save() {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const set = await saveQuestions(brandKey, toInputs(rows));
      setServer(set);
      setRows(toRows(set));
      setNotice(set.customized ? "savedCustom" : "savedDefault");
      reload();
    } catch (err) {
      setError({ kind: "save", message: errMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    const before = rows;
    setBeforeReset(null);
    setBusy("reset");
    setError(null);
    setNotice(null);
    try {
      const set = await resetQuestions(brandKey);
      setServer(set);
      setRows(toRows(set));
      setNotice("resetDone");
      setBeforeReset(before);
      reload();
    } catch (err) {
      setError({ kind: "reset", message: errMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function undoReset() {
    if (!beforeReset) return;
    setBusy("save");
    setError(null);
    try {
      const set = await saveQuestions(brandKey, toInputs(beforeReset));
      setServer(set);
      setRows(toRows(set));
      setNotice(set.customized ? "savedCustom" : "savedDefault");
      setBeforeReset(null);
      reload();
    } catch (err) {
      setError({ kind: "save", message: errMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  const renderRow = (r: Row) => {
    const nb = namesBrand(r);
    const own = r.source === "custom";
    return (
      <li key={r.key} className={`question${r.enabled ? "" : " is-off"}${own ? " is-own" : ""}`}>
        <div className="question-words">
          {own ? (
            <input value={r.text} maxLength={200} onChange={(e) => update(r.key, { text: e.target.value })} aria-label={t("pages.q.textLabel")} />
          ) : (
            <span>{asQuestion(r.text)}</span>
          )}
          {nb === true && <span className="chip">{t("pages.q.badgeNames")}</span>}
          {nb === null && <span className="chip chip-you">{t("pages.q.badgeUnsaved")}</span>}
        </div>
        <Hits hit={nb === false && hits ? hits.get(r.text) : undefined} />
        {own && (
          <button type="button" className="icon-btn" onClick={() => remove(r.key)} aria-label={t("pages.q.deleteLabel", { text: r.text })}>
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={r.enabled}
          className="switch"
          title={r.enabled ? t("pages.q.askedTitle") : t("pages.q.notAskedTitle")}
          onClick={() => update(r.key, { enabled: !r.enabled })}
          aria-label={t("pages.q.toggleLabel", { text: r.text })}
        />
      </li>
    );
  };

  const n = (x: number) => fmt.number(x);

  if (!server) {
    return (
      <p className="alert alert-warn" role="status">
        {t("brandinfo.questions.unavailable")}
      </p>
    );
  }

  return (
    <>
      <form
        className="name-form question-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={newText}
          maxLength={200}
          onChange={(e) => {
            setNewText(e.target.value);
            if (error?.kind === "duplicate") setError(null);
          }}
          placeholder={t("pages.q.newPlaceholder")}
          aria-label={t("pages.q.addTitle")}
          aria-invalid={error?.kind === "duplicate" ? true : undefined}
          aria-describedby="q-add-note"
        />
        <button type="submit" className="btn btn-primary" disabled={!newText.trim()}>
          <Plus size={18} aria-hidden="true" />
          {t("common.add")}
        </button>
      </form>
      <p id="q-add-note" className={error?.kind === "duplicate" ? "field-error" : "field-hint question-note"} role={error?.kind === "duplicate" ? "alert" : undefined}>
        {t(error?.kind === "duplicate" ? "pages.q.duplicate" : "pages.q.addNote")}
      </p>

      <Details>
        <div className="card">
          <label className="field">
            <span className="field-label">{t("pages.q.typeLabel")}</span>
            <select value={newIntent} onChange={(e) => setNewIntent(e.target.value)}>
              {ADDABLE_INTENTS.map((i) => (
                <option key={i} value={i}>
                  {intentLabel(i)}
                </option>
              ))}
            </select>
          </label>
          <dl className="kvs">
            {(
              [
                ["pages.q.asked", enabled.length],
                ["pages.q.counted", scored],
                ["pages.q.notCounted", unscored],
                ["pages.q.off", rows.length - enabled.length],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd className="num">{n(value)}</dd>
              </div>
            ))}
          </dl>
          {unchecked > 0 && <p className="small">{t.n("pages.q.unchecked", unchecked)}</p>}
          {server.content_hash && <code title="content_hash">{server.content_hash.slice(0, 12)}</code>}
        </div>
      </Details>

      {error && error.kind !== "duplicate" && (
        <p className="alert alert-error" role="alert">
          {t(error.kind === "save" ? "pages.q.saveErrorPlain" : "pages.q.resetErrorPlain")}
          <Details>
            {" "}
            <T k={error.kind === "save" ? "pages.q.saveError" : "pages.q.resetError"} vars={{ message: error.message }} />
          </Details>
        </p>
      )}
      {notice && (
        <p className="alert" role="status">
          {t(`pages.q.${notice}`)}{" "}
          {notice === "resetDone" && beforeReset && (
            <button type="button" className="link-quiet" onClick={undoReset} disabled={busy !== null}>
              {t("pages.q.undo")}
            </button>
          )}
        </p>
      )}

      {groups
        .filter(([, list]) => list.some((r) => r.enabled))
        .map(([intent, list]) => (
          <section key={intent} className="question-group">
            <h2>{intentLabel(intent)}</h2>
            <Details>
              <p className="small muted">
                {t("pages.q.groupCount", { on: n(list.filter((r) => r.enabled).length), total: n(list.length) })} <code>{intent}</code>
              </p>
            </Details>
            <ul className="questions">{list.filter((r) => r.enabled).map(renderRow)}</ul>
          </section>
        ))}

      {paused.length > 0 && (
        <section className="collapsible">
          <h2 className="collapsible-title">
            <button type="button" className="collapsible-head" aria-expanded={pausedOpen} aria-controls={pausedId} onClick={() => setPausedOpen((v) => !v)}>
              <span className="collapsible-name">{t("pages.q.pausedTitle", { n: fmt.number(paused.length) })}</span>
              <span className="collapsible-summary" />
              <DisclosureMark open={pausedOpen} />
            </button>
          </h2>
          <Collapse open={pausedOpen} id={pausedId}>
            <ul className="questions collapsible-body">{paused.map(renderRow)}</ul>
          </Collapse>
        </section>
      )}

      <div className="question-end">
        <button type="button" className="btn btn-secondary btn-small" onClick={reset} disabled={busy !== null}>
          {busy === "reset" ? t("pages.q.resetting") : t("pages.q.reset")}
        </button>
        {unscored > 0 && <p className="small">{t("pages.q.namedNote")}</p>}
        {experiments.status === "ready" && experiments.data.some(isActive) && <p className="small">{t("experiments.questionsWarning")}</p>}
      </div>

      <SaveBar open={dirty} busy={busy === "save"} note={t("pages.q.baseline")} save={t("pages.q.save")} onSave={save} onUndo={revert} />
    </>
  );
}
