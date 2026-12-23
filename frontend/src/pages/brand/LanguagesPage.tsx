import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getLanguages, startLanguageCheck } from "../../api/client";
import type { AnswerLang, CheckSummary, LanguageCheck, LanguageService, LanguageSetup } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { CheckCard, CheckChooser, ServicePicker } from "../../components/checks/CheckCard";
import { useCheckJob } from "../../components/checks/useCheckJob";
import { ContrastRow } from "../../components/languages/ContrastRow";
import { LanguageAnswers } from "../../components/languages/LanguageAnswers";
import { MIN_QUESTIONS } from "../../components/languages/languageModel";
import { LanguageSetupPanel } from "../../components/languages/LanguageSetupPanel";
import { ModuleShell } from "../../components/module/ModuleShell";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { useBrandData } from "./BrandContext";

const LANGS: AnswerLang[] = ["en", "hi", "mr"];

/**
 * The language gap: the same questions in English, Hindi and Marathi, compared. A separate
 * measurement that never enters the Visibility Index. ?check=<id> picks an older check.
 */
export function LanguagesPage() {
  const t = useT();
  const { brandKey } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState<LanguageSetup | null>(null);
  const state = useAsync(() => getLanguages(brandKey, checkId), [brandKey, checkId, version]);
  const data = state.status === "ready" ? state.data : null;
  const setup = saved ?? data?.setup ?? null;

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);

  return (
    <ModuleShell id="gaps" sub={{ title: t("languages.title"), blurb: t("languages.blurb") }}>
      {state.status === "loading" && <p className="status">{t("languages.loading")}</p>}
      {state.status === "error" && (
        <div className="alert alert-error" role="alert">
          {t("languages.loadError")}
        </div>
      )}
      {data && setup && (
        <>
          <RunCard brandKey={brandKey} services={data.services} setup={setup} hasCheck={!!data.check} onDone={onDone} />
          {data.check && <CheckView key={data.check.check_id} brandKey={brandKey} check={data.check} checks={data.checks} onPick={(id) => setParams({ check: id }, { replace: true })} />}
          <LanguageSetupPanel brandKey={brandKey} setup={setup} canDraft={data.can_draft} onSaved={setSaved} />
          <p className="muted small source-foot">{t("languages.foot")}</p>
        </>
      )}
    </ModuleShell>
  );
}

function RunCard({ brandKey, services, setup, hasCheck, onDone }: { brandKey: string; services: LanguageService[]; setup: LanguageSetup; hasCheck: boolean; onDone(): void }) {
  const t = useT();
  const fmt = useFormat();
  const [chosen, setChosen] = useState<string | null>(null);
  const [samples, setSamples] = useState(3);
  const check = useCheckJob(brandKey, "language_check", onDone);
  const service = services.find((s) => s.provider_id === chosen) ?? services.find((s) => s.live && s.configured) ?? services.find((s) => !s.live);
  const ready = setup.ready_count >= MIN_QUESTIONS && setup.names.some((n) => n.entity_id === "self" && n.names.length > 0);

  return (
    <CheckCard check={check} runningText={t("languages.run.running")} titleId="lang-run-title">
      <h2 id="lang-run-title">{t(hasCheck ? "languages.run.titleAgain" : "languages.run.titleFirst")}</h2>
      <p className="muted">{t("languages.run.intro")}</p>
      <div className="source-run-grid">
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
        <button
          type="button"
          className="btn btn-primary"
          disabled={check.busy || !service || !ready}
          onClick={() => service && check.start(() => startLanguageCheck(brandKey, { provider_id: service.provider_id, samples }))}
        >
          {t(service?.live ? "languages.run.start" : "languages.run.startPractice")}
        </button>
      </div>
      <p className="muted small">
        {!ready
          ? t("languages.run.notReady")
          : service?.live
            ? t("languages.run.cost", { questions: fmt.number(setup.ready_count), samples: fmt.number(samples), requests: fmt.number(setup.ready_count * samples * LANGS.length) })
            : t("languages.run.practiceNote")}{" "}
        {ready && samples < 3 && t("languages.run.moreSamples")}
      </p>
    </CheckCard>
  );
}

function CheckView({ brandKey, check, checks, onPick }: { brandKey: string; check: LanguageCheck; checks: CheckSummary[]; onPick(id: string): void }) {
  const t = useT();
  const fmt = useFormat();
  const practice = check.data_origin === "synthetic";
  const { counts } = check;
  const originOf = (c: CheckSummary) => (c.data_origin === "synthetic" ? t("pages.origin.synthetic") : t("languages.title"));

  return (
    <>
      <div className="source-meta">
        <span className={`badge ${practice ? "badge-synthetic" : "badge-live"}`}>{practice ? t("pages.origin.synthetic") : check.provider_label}</span>
        <span>{t("languages.check.when", { date: fmt.date(check.created_at) })}</span>
        <Details>{!practice && <code className="answer-model">{check.model_versions.join(", ")}</code>}</Details>
        <CheckChooser label={t("languages.check.choose")} value={check.check_id} checks={checks.map((c) => ({ ...c, name: originOf(c) }))} onChange={onPick} />
      </div>

      {practice && (
        <div className="alert alert-synthetic" role="note">
          {t("languages.note.practice")}
        </div>
      )}
      {check.status === "partial" && (
        <div className="alert alert-warn" role="note">
          {t("languages.note.partial", { done: fmt.number(counts.answers), total: fmt.number(counts.asked) })}
        </div>
      )}

      <div className="lang-contrasts">
        {check.contrasts.map((c) => (
          <ContrastRow key={c.language} contrast={c} />
        ))}
      </div>

      <ul className="lang-notes muted small">
        {counts.unapproved_translations > 0 && <li>{t.n("languages.note.unapproved", counts.unapproved_translations)}</li>}
        {LANGS.filter((l) => check.languages[l].in_another_language > 0).map((l) => (
          <li key={l}>
            {t.n("languages.note.otherLanguage", check.languages[l].in_another_language, { total: fmt.number(check.languages[l].answers), language: t(`languages.name.${l}`) })}
          </li>
        ))}
        {LANGS.filter((l) => check.languages[l].cut_short > 0).map((l) => (
          <li key={`${l}-cut`}>{t.n("languages.note.cutShort", check.languages[l].cut_short, { language: t(`languages.name.${l}`) })}</li>
        ))}
      </ul>

      <NamedTable check={check} />
      <LanguageAnswers brandKey={brandKey} check={check} />
    </>
  );
}

function NamedTable({ check }: { check: LanguageCheck }) {
  const t = useT();
  const fmt = useFormat();
  const rows = Object.entries(check.entities).sort(([a], [b]) => Number(b === "self") - Number(a === "self"));
  return (
    <section aria-labelledby="lang-table-title" className="lang-table">
      <div className="module-section-head">
        <div>
          <h2 id="lang-table-title">{t("languages.table.title")}</h2>
          <p>{t("languages.table.hint")}</p>
        </div>
      </div>
      <div className="card table-scroll">
        <table className="table">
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
              <tr key={id} className={id === "self" ? "is-self" : undefined}>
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
    </section>
  );
}
