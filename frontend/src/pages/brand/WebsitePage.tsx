import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getWebsite, startWebsiteCheck } from "../../api/client";
import { useAsync } from "../../api/useAsync";
import { CheckCard, CheckChooser } from "../../components/checks/CheckCard";
import { useCheckJob } from "../../components/checks/useCheckJob";
import { ModuleShell } from "../../components/module/ModuleShell";
import { SiteCodePanel } from "../../components/website/SiteCodePanel";
import { SiteResult } from "../../components/website/SiteResult";
import { SiteWall } from "../../components/website/SiteWall";
import { headline, readAddress, seen, sorted } from "../../components/website/websiteModel";
import { useFormat, useT } from "../../i18n";
import { brandPath } from "../../shell/paths";
import { PageLoading } from "../PageState";
import { useBrandData } from "./BrandContext";
import "../../styles/website.css";

/** Can AI read the shop's own site, and what to change. It asks no AI. ?check=<id> picks an older check. */
export function WebsitePage() {
  const t = useT();
  const fmt = useFormat();
  const { brandKey } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const [version, setVersion] = useState(0);
  const state = useAsync(() => getWebsite(brandKey, checkId), [brandKey, checkId, version]);
  const [data, setData] = useState(state.status === "ready" ? state.data : null);
  // The last answer stays on screen while a newer one loads, so nothing jumps.
  if (state.status === "ready" && state.data !== data) setData(state.data);
  const check = data?.check ?? null;
  const rows = useMemo(() => seen(check?.findings ?? []), [check]);
  const head = check && headline(check);
  const toFix = check ? sorted(check.findings).toFix.length : 0;

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);

  return (
    <ModuleShell
      section="fixes"
      title={!head ? t("website.title") : head === "fix" ? t.n("website.head.fix", toFix, { n: fmt.number(toFix) }) : t(`website.head.${head}`)}
      blurb={check ? (check.data_origin === "synthetic" ? t("website.note.practice") : undefined) : t("website.blurb")}
      actions={
        check && (
          <>
            {check.data_origin === "synthetic" ? <span className="chip chip-practice">{t("app.chip.practice")}</span> : <span className="chip">{hostOf(check.final_url)}</span>}
            {data && data.checks.length > 1 ? (
              <CheckChooser
                label={t("website.check.choose")}
                value={check.check_id}
                checks={data.checks.map((c) => ({ ...c, name: t(c.data_origin === "synthetic" ? "app.chip.practice" : "website.check.yours") }))}
                onChange={(id) => setParams({ check: id })}
              />
            ) : (
              <span className="small">{t("website.check.when", { date: fmt.date(check.created_at) })}</span>
            )}
          </>
        )
      }
      wall={<SiteWall rows={rows} read={!!check} />}
    >
      {!data && state.status === "loading" && <PageLoading words={t("website.loading")} />}
      {state.status === "error" && (
        <p className="alert alert-error" role="alert">
          {t("website.loadError")}
        </p>
      )}
      {data && (
        <>
          {check && <SiteResult key={check.check_id} brandKey={brandKey} check={check} code={data.code} />}
          <Read brandKey={brandKey} lastUrl={data.last_url} again={!!check} onDone={onDone} />
          <SiteCodePanel brandKey={brandKey} code={data.code} />
        </>
      )}
    </ModuleShell>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The address field, and what to do without a website. */
function Read({ brandKey, lastUrl, again, onDone }: { brandKey: string; lastUrl: string | null; again: boolean; onDone(): void }) {
  const t = useT();
  const [typed, setTyped] = useState(lastUrl ?? "");
  // A fault is told once the field is left or sent, not while the address is half typed.
  const [judged, setJudged] = useState(false);
  const [none, setNone] = useState(false);
  const check = useCheckJob(brandKey, "website_check", onDone);
  const address = readAddress(typed);
  const problem = "problem" in address ? address.problem : null;
  const fault = judged ? problem : null;
  const without = none || fault === "social" || fault === "listing";

  return (
    <CheckCard check={check} runningText={t("website.run.running")} titleId="site-run-title">
      <form
        className="site-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setJudged(true);
          if (problem === "empty") document.getElementById("site-url")?.focus();
          if ("url" in address) check.start(() => startWebsiteCheck(brandKey, address.url));
        }}
      >
        <h2>
          <label htmlFor="site-url" id="site-run-title">
            {t("website.address.label")}
          </label>
        </h2>
        <div className="name-form is-flat">
          <input
            id="site-url"
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t("website.address.placeholder")}
            value={typed}
            aria-invalid={!!fault}
            aria-describedby="site-url-note"
            onChange={(e) => {
              setTyped(e.target.value);
              setJudged(false);
            }}
            onBlur={() => setJudged(problem !== "empty")}
          />
          <button type="submit" className="btn btn-primary" disabled={check.busy}>
            {t(again ? "website.address.again" : "website.address.read")}
          </button>
        </div>
        <p id="site-url-note" className={fault ? "field-error" : "small"} aria-live="polite">
          {fault ? t(`website.address.${fault}`) : "host" in address ? t("website.address.willOpen", { host: address.host }) : ""}
        </p>
      </form>
      <div className="check-buttons">
        <button type="button" className="btn btn-secondary" aria-expanded={without} onClick={() => setNone((v) => !v)}>
          {t("website.none.ask")}
        </button>
        <button type="button" className="btn btn-ghost" disabled={check.busy} onClick={() => check.start(() => startWebsiteCheck(brandKey))}>
          {t("website.address.practice")}
        </button>
      </div>
      {without && (
        <div className="site-none">
          <h3>{t("website.none.title")}</h3>
          <p>{t("website.none.body")}</p>
          <div className="check-buttons">
            <Link to={brandPath(brandKey, "sources")} className="btn btn-secondary">
              {t("website.none.sources")}
            </Link>
            <Link to={brandPath(brandKey, "fixes")} className="btn btn-ghost">
              {t("website.none.fixes")}
            </Link>
          </div>
        </div>
      )}
    </CheckCard>
  );
}
