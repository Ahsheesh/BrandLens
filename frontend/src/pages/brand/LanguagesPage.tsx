import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getLanguageAnswers, getLanguages, startLanguageCheck } from "../../api/client";
import type { AnswerLang, LanguageCheck, LanguageService, LanguageSetup } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { BrandStage } from "../../brand/BrandStage";
import { CheckCard, CheckChooser, ServicePicker } from "../../components/checks/CheckCard";
import { exampleTree } from "../../components/checks/exampleTree";
import { useCheckJob } from "../../components/checks/useCheckJob";
import { LANGS, languageTree, MIN_QUESTIONS } from "../../components/languages/languageModel";
import { Contrasts, Disagreements, Tongues } from "../../components/languages/LanguageResult";
import { LanguageSetupPanel } from "../../components/languages/LanguageSetupPanel";
import { ModuleShell } from "../../components/module/ModuleShell";
import { Portrait } from "../../tree/Portrait";
import { blankTree } from "../../tree/model";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { PageLoading } from "../PageState";
import { useBrandData } from "./BrandContext";
import "../../styles/languages.css";

/**
 * The same questions in English, Hindi and Marathi. A measurement of its own that never enters the
 * score. ?check=<id> picks an older check, ?setup=1 opens the translated questions.
 */
export function LanguagesPage() {
  const t = useT();
  const fmt = useFormat();
  const { brandKey, labelOf } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const editing = params.get("setup") === "1";
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState<LanguageSetup | null>(null);
  const state = useAsync(() => getLanguages(brandKey, checkId), [brandKey, checkId, version]);
  const [data, setData] = useState(state.status === "ready" ? state.data : null);
  // The last answer stays on screen while a newer one loads, so nothing jumps.
  if (state.status === "ready" && state.data !== data) setData(state.data);
  const setup = saved ?? data?.setup ?? null;

  const check = data?.check ?? null;
  const loaded = useAsync(() => (check ? getLanguageAnswers(brandKey, check.check_id) : Promise.resolve(null)), [brandKey, check?.check_id]);
  const answers = loaded.status === "ready" ? loaded.data : null;
  const trees = useMemo(() => (check ? LANGS.map((l) => (answers ? languageTree(answers, check, l, labelOf) : blankTree(check.questions.length))) : []), [answers, check, labelOf]);
  const [lang, setLang] = useState<AnswerLang>("en");
  const [open, setOpen] = useState<number | null>(null);

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);
  const openSetup = () => setParams({ setup: "1" });
  const named = (l: AnswerLang) => fmt.number(check?.languages[l].entities.self?.named ?? 0);

  if (data && setup && editing) return <LanguageSetupPanel brandKey={brandKey} setup={setup} canDraft={data.can_draft} onSaved={setSaved} onClose={() => setParams({}, { replace: true })} />;

  return (
    <ModuleShell
      section="analysis"
      title={t("languages.title")}
      blurb={check ? t("languages.headline", { en: named("en"), hi: named("hi"), mr: named("mr") }) : t("languages.blurb")}
      wall={
        check && answers ? (
          <BrandStage model={trees[LANGS.indexOf(lang)]} names={check.entities} current={open} onOpen={setOpen}>
            <p className="label-where" lang={lang}>
              {t(`languages.own.${lang}`)}
            </p>
            <p className="label-score">
              <b>{named(lang)}</b>
              <span>
                <span>{t("languages.wall.named", { total: fmt.number(check.languages[lang].entities.self?.answers ?? 0) })}</span>
              </span>
            </p>
          </BrandStage>
        ) : undefined
      }
      actions={
        check && (
          <>
            {check.data_origin === "synthetic" && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
            {data && data.checks.length > 1 ? (
              <CheckChooser
                label={t("languages.check.choose")}
                value={check.check_id}
                checks={data.checks.map((c) => ({ ...c, name: t(c.data_origin === "synthetic" ? "app.chip.practice" : "languages.check.real") }))}
                onChange={(id) => setParams({ check: id })}
              />
            ) : (
              <span className="small">{t("languages.check.when", { date: fmt.date(check.created_at) })}</span>
            )}
          </>
        )
      }
    >
      {!data && state.status === "loading" && <PageLoading words={t("languages.loading")} />}
      {state.status === "error" && (
        <p className="alert alert-error" role="alert">
          {t("languages.loadError")}
        </p>
      )}
      {data && setup && (
        <>
          {check ? (
            <>
              <Tongues trees={trees} check={check} value={lang} onPick={setLang} />
              <Contrasts contrasts={check.contrasts} />
              <Caveats check={check} onSetup={openSetup} />
              {loaded.status === "error" && (
                <p className="alert alert-error" role="alert">
                  {t("languages.answers.loadError")}
                </p>
              )}
              {answers && <Disagreements key={check.check_id} check={check} trees={trees} answers={answers} open={open} onOpen={setOpen} />}
              <Details block>
                <EveryBusiness check={check} />
              </Details>
            </>
          ) : (
            <Example />
          )}
          <Ask brandKey={brandKey} services={data.services} setup={setup} hasCheck={!!check} onDone={onDone} onSetup={openSetup} />
          <p className="small muted">{t("languages.foot")}</p>
        </>
      )}
    </ModuleShell>
  );
}

/** Before the first check: what the three trees will show. */
function Example() {
  const t = useT();
  const trees = [exampleTree(11, { 0: 0.8, 1: 1, 2: 1, 3: 0.6, 5: 0.8, 7: 0.9, 8: 1, 10: 0.7 }), exampleTree(11, { 1: 0.8, 2: 0.7, 7: 0.9, 8: 0.6 }), exampleTree(11, { 2: 1, 5: 0.6 })];
  return (
    <figure className="tongues-example paper-coal">
      <figcaption>
        <h2>{t("languages.empty.title")}</h2>
        <p>{t("languages.empty.body")}</p>
        <span className="chip chip-practice">{t("languages.empty.example")}</span>
      </figcaption>
      <div>
        {LANGS.map((l, i) => (
          <span key={l}>
            <i className="tongue-tree">
              <Portrait model={trees[i]} spread={0.9} />
            </i>
            <b lang={l}>{t(`languages.own.${l}`)}</b>
          </span>
        ))}
      </div>
    </figure>
  );
}

/** What to know before trusting the numbers. */
function Caveats({ check, onSetup }: { check: LanguageCheck; onSetup(): void }) {
  const t = useT();
  const fmt = useFormat();
  const { counts } = check;
  return (
    <ul className="caveats">
      {check.data_origin === "synthetic" && <li>{t("languages.note.practice")}</li>}
      {counts.unapproved_translations > 0 && (
        <li>
          {t.n("languages.note.unapproved", counts.unapproved_translations, { n: fmt.number(counts.unapproved_translations) })}{" "}
          <button type="button" className="link-quiet" onClick={onSetup}>
            {t("languages.note.read")}
          </button>
        </li>
      )}
      {check.status === "partial" && <li>{t("languages.note.partial", { done: fmt.number(counts.answers), total: fmt.number(counts.asked) })}</li>}
      {LANGS.filter((l) => check.languages[l].in_another_language > 0).map((l) => (
        <li key={l}>
          {t.n("languages.note.otherLanguage", check.languages[l].in_another_language, {
            n: fmt.number(check.languages[l].in_another_language),
            total: fmt.number(check.languages[l].answers),
            language: t(`languages.name.${l}`),
          })}
        </li>
      ))}
      {LANGS.filter((l) => check.languages[l].cut_short > 0).map((l) => (
        <li key={`${l}-cut`}>{t.n("languages.note.cutShort", check.languages[l].cut_short, { n: fmt.number(check.languages[l].cut_short), language: t(`languages.name.${l}`) })}</li>
      ))}
    </ul>
  );
}

function EveryBusiness({ check }: { check: LanguageCheck }) {
  const t = useT();
  const fmt = useFormat();
  const rows = Object.entries(check.entities).sort(([a], [b]) => Number(b === "self") - Number(a === "self"));
  return (
    <section className="panel" aria-labelledby="lang-table-title">
      <h2 id="lang-table-title">{t("languages.table.title")}</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("languages.table.business")}</th>
              {LANGS.map((l) => (
                <th key={l} scope="col" className="num">
                  {t(`languages.name.${l}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, name]) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                {LANGS.map((l) => {
                  const c = check.languages[l].entities[id];
                  return (
                    <td key={l} className="num">
                      {c?.share == null ? "–" : t("languages.table.cell", { share: fmt.percent(c.share), named: fmt.number(c.named), total: fmt.number(c.answers) })}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {check.model_versions.length > 0 && <p className="muted small">{check.model_versions.join(", ")}</p>}
    </section>
  );
}

/** The one thing to do next: finish the translations when they aren't ready, else ask. */
function Ask({ brandKey, services, setup, hasCheck, onDone, onSetup }: { brandKey: string; services: LanguageService[]; setup: LanguageSetup; hasCheck: boolean; onDone(): void; onSetup(): void }) {
  const t = useT();
  const fmt = useFormat();
  const [chosen, setChosen] = useState<string | null>(null);
  const [samples, setSamples] = useState(3);
  const check = useCheckJob(brandKey, "language_check", onDone);
  const service = services.find((s) => s.provider_id === chosen) ?? services.find((s) => s.live && s.configured) ?? services.find((s) => !s.live);
  const ready = setup.ready_count >= MIN_QUESTIONS && setup.names.some((n) => n.entity_id === "self" && n.names.length > 0);

  return (
    <CheckCard check={check} runningText={t("languages.run.running")} titleId="lang-run-title">
      <h2 id="lang-run-title">{t(!ready ? "languages.run.titleSetup" : hasCheck ? "languages.run.titleAgain" : "languages.run.titleFirst")}</h2>
      <p>
        {!ready
          ? t("languages.run.needs", { n: fmt.number(MIN_QUESTIONS) })
          : service?.live
            ? t("languages.run.cost", { questions: fmt.number(setup.ready_count), samples: fmt.number(samples), requests: fmt.number(setup.ready_count * samples * LANGS.length) })
            : t("languages.run.practiceNote")}{" "}
        {ready && setup.unapproved_count > 0 && t.n("languages.run.unapproved", setup.unapproved_count, { n: fmt.number(setup.unapproved_count) })}
      </p>
      {ready && (
        <div className="check-options">
          <ServicePicker
            services={services}
            value={service?.provider_id ?? ""}
            onChange={setChosen}
            samples={samples}
            onSamples={setSamples}
            labels={{
              service: t("languages.run.service"),
              practice: t("languages.run.practice"),
              needsKey: (s) => t("languages.run.needsKey", { service: s }),
              samples: t("languages.run.samples"),
            }}
          />
        </div>
      )}
      <div className="check-buttons">
        {ready ? (
          <button type="button" className="btn btn-primary" disabled={check.busy || !service} onClick={() => service && check.start(() => startLanguageCheck(brandKey, { provider_id: service.provider_id, samples }))}>
            {t(!service?.live ? "languages.run.startPractice" : hasCheck ? "languages.run.again" : "languages.run.start")}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onSetup}>
            {t("languages.run.setUp")}
          </button>
        )}
        {ready && (
          <button type="button" className="btn btn-secondary" onClick={onSetup}>
            {t("languages.run.editQuestions")}
          </button>
        )}
      </div>
    </CheckCard>
  );
}
