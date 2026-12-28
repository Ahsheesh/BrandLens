// Adding a business: one question at a time on the open wall, and beside it a tree with a branch for every question AI will
// be asked. Kept in sessionStorage, so a reload loses nothing.
import { ArrowLeft, ArrowRight, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, createBrand, getQuestions } from "../../api/client";
import { asQuestion } from "../../brand/describe";
import { splitList } from "../../components/brandinfo/listFields";
import { Tree } from "../../tree/Tree";
import { POSES } from "../../tree/looks";
import { placesTree } from "../../tree/model";
import { stage } from "../../tree/stage";
import { T, useFormat, useT } from "../../i18n";
import type { MessageKey, Vars } from "../../i18n";
import { Details } from "../../settings/details";
import { Frame } from "../../shell/Frame";
import { Logo } from "../../shell/Logo";
import { brandPath } from "../../shell/paths";
import { PlantLabel, Split } from "../../shell/Split";
import { ChipInput } from "./ChipInput";
import { arcAt, arcOf, arcPlaces, fieldOfError, joinList, PLACES, previewQuestions, suggestions } from "./preview";
import { EMPTY, isRequired, toSpec, validateField } from "./validate";
import type { FieldId, Values } from "./validate";
import "../../styles/setup.css";

const STEPS: FieldId[] = ["name", "category", "cities", "competitors", "audiences", "jobs", "aliases"];
const SINGLE = new Set<FieldId>(["name", "category"]);
const THIN = 10;
const KEY = "bv.setup";

interface Saved {
  values: Values;
  step: number;
  reached: number;
  created: { key: string; name: string } | null;
}

/** What was typed before a reload, unless the front page has since sent a different name. */
function start(name: string): Saved {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && (!name || saved.values.name === name)) return { ...saved, values: { ...EMPTY, ...saved.values } };
  } catch {
    // Private mode, or something else wrote the key: start fresh.
  }
  const step = name.trim() ? 1 : 0;
  return { values: { ...EMPTY, name }, step, reached: step, created: null };
}

type Failure = { step: number; key: MessageKey; vars?: Vars; tech?: string };

export function SetupPage() {
  const t = useT();
  const [params] = useSearchParams();
  const [saved, setSaved] = useState(() => start(params.get("name") ?? ""));
  const [draft, setDraft] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [undo, setUndo] = useState<Saved | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { values, step, reached, created } = saved;
  const field = STEPS[step];
  const last = step === STEPS.length - 1;
  const list = !SINGLE.has(field);

  useLayoutEffect(() => stage.paper("forest"), []);

  // What has been typed counts at once, so the tree follows every key.
  const live = useMemo(() => (list && draft.trim() ? { ...values, [field]: joinList(values[field], draft) } : values), [values, draft, field, list]);
  const error = validateField(field, live);
  const shown = failure?.step === step ? failure : tried && error ? error : null;

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ ...saved, values: live }));
    } catch {
      // Without storage a reload starts again; nothing else changes.
    }
  }, [saved, live]);

  // Once the business exists, leaving this screen ends the form.
  const done = !!created;
  useEffect(() => {
    if (!done) return;
    return () => sessionStorage.removeItem(KEY);
  }, [done]);

  useEffect(() => {
    if (!created) input.current?.focus({ preventScroll: true });
  }, [step, created]);

  const wrong = shown?.key;
  useEffect(() => {
    if (wrong) document.getElementById("setup-error")?.scrollIntoView({ block: "nearest" });
  }, [wrong]);

  const set = (next: string) => {
    setSaved((s) => ({ ...s, values: { ...s.values, [field]: next } }));
    setFailure(null);
    setUndo(null);
  };

  const go = (to: number) => {
    setSaved((s) => ({ ...s, values: live, step: to, reached: Math.max(s.reached, to) }));
    setDraft("");
    setTried(false);
  };

  /** A later step opens once it has been seen and everything before it is in order. */
  const open = (i: number) => i <= reached && STEPS.slice(0, i).every((id) => !validateField(id, live));

  async function create() {
    setBusy(true);
    setFailure(null);
    try {
      const brand = await createBrand(toSpec(live));
      setSaved((s) => ({ ...s, values: live, created: { key: brand.brand_key, name: brand.brand } }));
      setDraft("");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof ApiError && err.status === 0) setFailure({ step, key: "setup.err.offline" });
      else {
        const where = fieldOfError(message);
        const at = where ? STEPS.indexOf(where) : step;
        const taken = /already exists/i.test(message);
        go(at);
        setFailure({ step: at, key: taken ? "setup.err.taken" : "setup.err.refused", vars: { name: live.name.trim() }, tech: message });
      }
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (error) {
      setTried(true);
      input.current?.focus();
      return;
    }
    if (last) void create();
    else go(step + 1);
  }

  const startOver = () => {
    setUndo({ ...saved, values: live });
    setSaved({ values: EMPTY, step: 0, reached: 0, created: null });
    setDraft("");
    setTried(false);
    setFailure(null);
  };

  const offers = created ? [] : suggestions(field, live);
  const typed = Object.values(live).some((v) => v.trim());

  if (created)
    return (
      <Frame brand={{ brandKey: created.key, name: created.name }}>
        <Ready brandKey={created.key} name={created.name} preview={previewQuestions(values)} />
      </Frame>
    );

  return (
    <div className="setup">
      <header className="bar setup-top">
        <Link to="/" className="bar-logo" aria-label={t("app.nav.landing")}>
          <Logo />
        </Link>
        <nav aria-label={t("setup.steps")}>
          <ol className="setup-steps">
            {STEPS.map((id, i) => (
              <li key={id}>
                <button type="button" disabled={!open(i)} aria-current={i === step ? "step" : undefined} data-done={i < reached || live[id].trim() ? "" : undefined} onClick={() => go(i)}>
                  {t(`setup.step.${id}` as MessageKey)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <Link to="/app" className="icon-btn" aria-label={t("setup.close")} title={t("setup.close")}>
          <X size={24} aria-hidden="true" />
        </Link>
      </header>

      <main className="setup-body" id="main" tabIndex={-1}>
        <form className="setup-ask" onSubmit={submit} noValidate>
          <div key={field} className="setup-q">
            <h1>
              <label htmlFor="setup-field">{t(`setup.q.${field}` as MessageKey)}</label>
            </h1>
            <p id="setup-help">{t(`setup.help.${field}` as MessageKey)}</p>
            {list ? (
              <ChipInput
                id="setup-field"
                ref={input}
                value={values[field]}
                draft={draft}
                onChange={(value, text) => {
                  set(value);
                  setDraft(text);
                }}
                placeholder={t(`setup.ex.${field}` as MessageKey)}
                invalid={!!shown}
                describedBy="setup-help setup-error"
              />
            ) : (
              <div className={`setup-box${shown ? " is-invalid" : ""}`}>
                <input
                  ref={input}
                  id="setup-field"
                  value={values[field]}
                  onChange={(e) => set(e.target.value)}
                  placeholder={t(`setup.ex.${field}` as MessageKey)}
                  aria-invalid={shown ? true : undefined}
                  aria-describedby="setup-help setup-error"
                  autoComplete={field === "name" ? "organization" : "off"}
                  enterKeyHint="next"
                />
              </div>
            )}
            <div id="setup-error" role="alert">
              {shown && (
                <p className="setup-error">
                  {t(shown.key, shown.vars)}
                  {failure?.step === step && failure.tech && (
                    <Details>
                      {" "}
                      <span className="small" lang="en">
                        {failure.tech}
                      </span>
                    </Details>
                  )}
                </p>
              )}
            </div>
            {offers.length > 0 && (
              <ul className="setup-offers" aria-label={t("setup.tapToAdd")}>
                {offers.map((o) => (
                  <li key={o}>
                    <button
                      type="button"
                      className="btn"
                      aria-label={t("setup.addSuggestion", { item: o })}
                      onClick={() => {
                        set(list ? joinList(values[field], o) : o);
                        input.current?.focus({ preventScroll: true });
                      }}
                    >
                      <Plus size={16} aria-hidden="true" />
                      {o}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="setup-actions">
            <button type="submit" className="btn btn-primary btn-big" disabled={busy}>
              {last ? (busy ? t("setup.finishing") : t("setup.finish")) : !isRequired(field) && !live[field].trim() ? t("setup.skip") : t("setup.next")}
              <ArrowRight size={20} aria-hidden="true" />
            </button>
            {step > 0 && (
              <button type="button" className="btn btn-ghost btn-big" onClick={() => go(step - 1)}>
                <ArrowLeft size={20} aria-hidden="true" />
                {t("setup.back")}
              </button>
            )}
            {undo ? (
              <span role="status">
                {t("setup.cleared")}{" "}
                <button
                  type="button"
                  className="link-quiet"
                  onClick={() => {
                    setSaved(undo);
                    setUndo(null);
                  }}
                >
                  {t("setup.undo")}
                </button>
              </span>
            ) : (
              typed && (
                <button type="button" className="link-quiet" onClick={startOver}>
                  {t("setup.startOver")}
                </button>
              )
            )}
          </div>
        </form>
        <Preview values={live} field={field} />
      </main>
    </div>
  );
}

/** The tree while typing: a branch for each question so far, stitches where more could be, and its newest question on the
 * label. Until it is known what the business is, every letter of its name is a branch. */
function Preview({ values, field }: { values: Values; field: FieldId }) {
  const t = useT();
  const [chosen, setChosen] = useState<number | null>(null);
  const texts = useMemo(() => previewQuestions(values), [values]);
  const count = texts.filter(Boolean).length;
  const letters = field === "name" && !count ? values.name.replace(/\s/g, "").length : 0;
  const model = useMemo(() => placesTree(texts, (i) => !!texts[i] || i < letters), [texts, letters]);
  const empty = useMemo(() => new Set(model.branches.flatMap((p, i) => (p.fill ? [] : [i]))), [model]);
  const arc = arcOf[field];
  const lit = useMemo(() => (arc && count ? new Set(arcPlaces(arc)) : null), [arc, count]);

  // The question the owner just changed: the last one in this step's arc, else the first of all.
  const mine = arc && splitList(values[field]).length ? arcPlaces(arc).filter((i) => texts[i]) : [];
  const newest = mine.length ? texts[mine[mine.length - 1]] : texts.find(Boolean);
  const words = (i: number) => (texts[i] ? asQuestion(texts[i]) : t(`setup.empty.${arcAt(i)}` as MessageKey));

  return (
    <aside className="setup-wall">
      <Tree
        model={model}
        label={t("setup.tree", { n: count })}
        valueText={count ? (i) => t("setup.tree.value", { n: i + 1, total: PLACES, question: words(i) }) : undefined}
        onChoose={setChosen}
        highlight={lit}
        hoped={empty}
        pose={POSES.opposite}
      />
      <PlantLabel>
        <p key={chosen ?? newest} className="label-question">
          {chosen !== null && count ? words(chosen) : newest ? asQuestion(newest) : t("setup.tree.empty")}
        </p>
        {count > 0 && <p>{t.n("setup.tree.count", count)}</p>}
      </PlantLabel>
    </aside>
  );
}

/** Saved. The real questions from the server, and the one button that asks them. */
function Ready({ brandKey, name, preview }: { brandKey: string; name: string; preview: (string | null)[] }) {
  const t = useT();
  const fmt = useFormat();
  const navigate = useNavigate();
  // null while loading; empty when they couldn't be read.
  const [questions, setQuestions] = useState<string[] | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    getQuestions(brandKey).then(
      (set) => setQuestions(set.questions.filter((q) => q.enabled && q.scored).map((q) => q.text)),
      () => setQuestions([]),
    );
  }, [brandKey]);

  const texts = useMemo(() => (questions?.length ? questions : preview.filter((q): q is string => !!q)), [questions, preview]);
  const model = useMemo(() => placesTree(texts, () => true), [texts]);
  const lit = useMemo(() => (pointed === null ? null : new Set([pointed])), [pointed]);

  return (
    <Split
      wall={
        <>
          <Tree
            model={model}
            label={t("setup.tree", { n: texts.length })}
            valueText={(i) => t("setup.tree.value", { n: i + 1, total: texts.length, question: asQuestion(texts[i] ?? "") })}
            onChoose={setPointed}
            highlight={lit}
          />
          <PlantLabel>
            {pointed !== null ? (
              <p className="label-question">{asQuestion(texts[pointed] ?? "")}</p>
            ) : (
              <p className="label-score">
                <b>{fmt.number(texts.length)}</b>
                <span>
                  <span>{t.n("setup.tree.branches", texts.length)}</span>
                  <span>{t("setup.tree.lights")}</span>
                </span>
              </p>
            )}
          </PlantLabel>
        </>
      }
    >
      <div className="module">
        <header className="page-top">
          <div className="page-titles">
            <h1 ref={heading} tabIndex={-1}>
              {t("setup.ready")}
            </h1>
            <p className="page-blurb" role="status">
              {questions === null ? t("setup.ready.loading") : questions.length ? <T k={questions.length === 1 ? "setup.ready.count_one" : "setup.ready.count_other"} vars={{ n: questions.length, name }} /> : t("setup.ready.noList")}
            </p>
            {!!questions?.length && questions.length < THIN && <p>{t("setup.thin")}</p>}
          </div>
          <div className="check-buttons">
            <button type="button" className="btn btn-primary btn-big" onClick={() => navigate(`${brandPath(brandKey, "check")}?go=1`)}>
              {t("setup.ask")}
              <ArrowRight size={20} aria-hidden="true" />
            </button>
            <Link to={`${brandPath(brandKey, "details")}#questions`} className="btn btn-ghost btn-big">
              {t("setup.change")}
            </Link>
          </div>
        </header>
        {!!questions?.length && (
          <ol className="rows" aria-label={t("setup.list")}>
            {questions.map((q, i) => (
              <li key={q} className={`row${pointed === i ? " is-on" : ""}`} onPointerEnter={() => setPointed(i)} onPointerLeave={() => setPointed(null)}>
                {asQuestion(q)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </Split>
  );
}
