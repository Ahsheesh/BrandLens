// Settings for the whole app: how it looks, its language, how much it shows, and which AIs it can ask. The tree on the
// wall has a branch for each AI, lit once it is connected. The gear closes the page again.
import NumberFlow from "@number-flow/react";
import { Check } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { listProviders } from "../../api/client";
import type { ProviderInfo } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { exampleChecks } from "../../brand/example";
import { checkView } from "../../brand/view";
import { toast } from "../../components/Toaster";
import { FlatTree } from "../../tree/FlatTree";
import { Tree } from "../../tree/Tree";
import { branchLooks } from "../../tree/looks";
import { blankTree, placesTree } from "../../tree/model";
import { getT, LANGS, loadLanguage, useLang, useT } from "../../i18n";
import type { Lang } from "../../i18n";
import { chime, setSound, soundOn } from "../../settings/sound";
import { PlantLabel, Split } from "../../shell/Split";
import { useAnalytical } from "../../shell/tools";
import { sortAis } from "./aiSetup";
import { Connections } from "./Connections";
import "../../styles/settings.css";

const last = exampleChecks()[4];
const PICTURE = branchLooks(checkView(last.snapshot, last.answers, (id) => id).model.branches);
const ASLEEP = blankTree(11);

function Part({ id, title, body, children }: { id: string; title: string; body: ReactNode; children: ReactNode }) {
  return (
    <section className="panel" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        <p>{body}</p>
      </header>
      {children}
    </section>
  );
}

function Toggle({ on, onChange, title, hint }: { on: boolean; onChange: () => void; title: string; hint: string }) {
  return (
    <div className="switch-row">
      <p>
        <b>{title}</b>
        <br />
        {hint}
      </p>
      <button type="button" role="switch" aria-checked={on} aria-label={title} className="switch" onClick={onChange} />
    </div>
  );
}

/** One branch for each AI. Pointing at it names it, pressing it opens the way to connect it. */
function Wall({ ais, onOpen }: { ais: ProviderInfo[]; onOpen: (id: string) => void }) {
  const t = useT();
  const [chosen, setChosen] = useState<number | null>(null);
  const on = ais.filter((a) => a.configured).length;
  const model = useMemo(() => (ais.length ? placesTree(ais.map((a) => a.label), (i) => ais[i].configured) : ASLEEP), [ais]);
  const missing = useMemo(() => new Set(ais.flatMap((a, i) => (a.configured ? [] : [i]))), [ais]);
  const state = (a: ProviderInfo) => t(a.configured ? "pages.ais.connected" : "pages.ais.notSetUp");
  const at = chosen === null ? undefined : ais[chosen];
  const open = useCallback((i: number) => onOpen(ais[i].provider_id), [ais, onOpen]);
  return (
    <>
      <Tree
        model={model}
        label={t("settings.wall.label", { n: on, total: ais.length })}
        valueText={ais.length ? (i) => t("settings.wall.value", { ai: ais[i].label, state: state(ais[i]) }) : undefined}
        onChoose={setChosen}
        onOpen={ais.length ? open : undefined}
        hoped={missing}
      />
      {ais.length > 0 && (
        <PlantLabel>
          {at ? (
            <>
              <p className="label-question">{at.label}</p>
              <p className="label-verdict">{state(at)}</p>
            </>
          ) : (
            <p className="label-score">
              <b>
                <NumberFlow value={on} />
              </b>
              <span>
                <span>{t.n("settings.wall.count", on)}</span>
                <span>{t("settings.wall.of", { total: ais.length })}</span>
              </span>
            </p>
          )}
        </PlantLabel>
      )}
    </>
  );
}

export function SettingsPage() {
  const t = useT();
  const { lang, setLang } = useLang();
  const view = useAnalytical();
  const [sound, setOn] = useState(soundOn);
  const providers = useAsync(listProviders, []);
  const ais = useMemo(() => (providers.status === "ready" ? sortAis(providers.data.filter((p) => p.kind === "live")) : []), [providers]);
  const [opened, setOpened] = useState<{ id: string } | null>(null);
  const open = useCallback((id: string) => setOpened({ id }), []);

  const choose = (to: Lang) =>
    void loadLanguage(to).then(
      () => {
        setLang(to);
        toast(getT(to)("app.tools.languageChanged"));
      },
      () => toast(t("common.offline")),
    );

  return (
    <Split wall={<Wall ais={ais} onOpen={open} />}>
      <div className="module">
        <header className="page-top">
          <div className="page-titles">
            <h1>{t("settings.title")}</h1>
            <p className="page-blurb">{t("settings.blurb")}</p>
          </div>
        </header>

        <Part id="set-look" title={t("settings.look.title")} body={t("settings.look.body")}>
          <fieldset className="looks">
            <legend className="sr-only">{t("settings.look.title")}</legend>
            {(["dark", "light"] as const).map((v) => (
              <label key={v} className="look">
                <input type="radio" name="look" checked={v === "dark"} disabled={v === "light"} readOnly />
                <span className={`look-picture look-${v}`} aria-hidden="true">
                  <FlatTree branches={PICTURE} size="medium" />
                </span>
                <span className="look-name">
                  <Check size={17} strokeWidth={2.6} aria-hidden="true" />
                  {t(`settings.look.${v}`)}
                </span>
              </label>
            ))}
          </fieldset>
        </Part>

        <Part id="set-language" title={t("settings.language.title")} body={t("settings.language.body")}>
          <div className="pick" role="group" aria-label={t("settings.language.title")}>
            {LANGS.map((l) => (
              <button key={l.code} type="button" lang={l.code} aria-pressed={lang === l.code} onClick={() => choose(l.code)}>
                {l.label}
              </button>
            ))}
          </div>
          <p className="small muted">{t("settings.language.draft")}</p>
        </Part>

        <Part id="set-reading" title={t("settings.reading.title")} body={t("settings.reading.body")}>
          <Toggle on={view.on} onChange={view.toggle} title={t("app.tools.analytical")} hint={t("settings.reading.analytical")} />
          <Toggle
            on={sound}
            onChange={() => {
              setOn(!sound);
              setSound(!sound);
              if (!sound) chime(true);
            }}
            title={t("settings.sound")}
            hint={t("settings.soundHint")}
          />
        </Part>

        <Part id="set-ais" title={t("settings.ais.title")} body={t("settings.ais.body")}>
          <Connections status={providers.status} error={providers.status === "error" ? providers.error : null} ais={ais} opened={opened} />
        </Part>
      </div>
    </Split>
  );
}
