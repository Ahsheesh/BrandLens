import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getWebsite, startWebsiteCheck } from "../../api/client";
import type { CheckSummary, WebsiteCheck, WebsiteFinding, WebsiteStatus } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { CheckCard, CheckChooser } from "../../components/checks/CheckCard";
import { useCheckJob } from "../../components/checks/useCheckJob";
import { ModuleShell } from "../../components/module/ModuleShell";
import { SiteCodePanel } from "../../components/website/SiteCodePanel";
import { grouped, sentence } from "../../components/website/websiteModel";
import { T, useFormat, useT } from "../../i18n";
import { useBrandData } from "./BrandContext";

const TONE: Record<WebsiteStatus, string> = { ok: "badge-ok", problem: "badge-job-failed", warning: "badge-warn", info: "badge-muted", unknown: "badge-muted" };

/** The website check: may AI crawlers read the shop's own site, and are its details there to be read?
 * Plus code to paste in, built from the confirmed facts. ?check=<id> picks an older check. */
export function WebsitePage() {
  const t = useT();
  const { brandKey } = useBrandData();
  const [params, setParams] = useSearchParams();
  const checkId = params.get("check");
  const [version, setVersion] = useState(0);
  const state = useAsync(() => getWebsite(brandKey, checkId), [brandKey, checkId, version]);
  const data = state.status === "ready" ? state.data : null;

  const onDone = useCallback(() => {
    setParams(new URLSearchParams(), { replace: true });
    setVersion((n) => n + 1);
  }, [setParams]);

  return (
    <ModuleShell id="gaps" sub={{ title: t("website.title"), blurb: t("website.blurb") }}>
      {state.status === "loading" && <p className="status">{t("website.loading")}</p>}
      {state.status === "error" && (
        <div className="alert alert-error" role="alert">
          {t("website.loadError")}
        </div>
      )}
      {data && (
        <>
          <RunCard brandKey={brandKey} lastUrl={data.last_url} onDone={onDone} />
          {data.check && <CheckView check={data.check} checks={data.checks} onPick={(id) => setParams({ check: id }, { replace: true })} />}
          <SiteCodePanel brandKey={brandKey} code={data.code} />
          <p className="muted small source-foot">{t("website.foot")}</p>
        </>
      )}
    </ModuleShell>
  );
}

function RunCard({ brandKey, lastUrl, onDone }: { brandKey: string; lastUrl: string | null; onDone(): void }) {
  const t = useT();
  const [url, setUrl] = useState(lastUrl ?? "");
  const check = useCheckJob(brandKey, "website_check", onDone);
  return (
    <CheckCard check={check} runningText={t("website.run.running")} titleId="site-run-title">
      <h2 id="site-run-title">{t("website.run.title")}</h2>
      <p className="muted">{t("website.run.intro")}</p>
      <form
        className="site-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) check.start(() => startWebsiteCheck(brandKey, url.trim()));
        }}
      >
        <label className="field">
          {t("website.run.url")}
          <input type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} placeholder="www.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={check.busy || !url.trim()}>
          {t("website.run.start")}
        </button>
        <button type="button" className="btn btn-secondary" disabled={check.busy} onClick={() => check.start(() => startWebsiteCheck(brandKey))}>
          {t("website.run.practice")}
        </button>
      </form>
    </CheckCard>
  );
}

function CheckView({ check, checks, onPick }: { check: WebsiteCheck; checks: CheckSummary[]; onPick(id: string): void }) {
  const t = useT();
  const fmt = useFormat();
  const practice = check.data_origin === "synthetic";
  const { access, details } = grouped(check.findings);
  const problems = check.findings.filter((f) => f.status === "problem").length;

  return (
    <>
      <div className="source-meta">
        <span className={`badge ${practice ? "badge-synthetic" : "badge-live"}`}>{practice ? t("pages.origin.synthetic") : hostOf(check.final_url)}</span>
        <span>{t("website.check.when", { date: fmt.date(check.created_at) })}</span>
        <CheckChooser
          label={t("website.check.choose")}
          value={check.check_id}
          checks={checks.map((c) => ({ ...c, name: c.data_origin === "synthetic" ? t("pages.origin.synthetic") : t("website.title") }))}
          onChange={onPick}
        />
      </div>
      {practice && (
        <div className="alert alert-synthetic" role="note">
          {t("website.note.practice")}
        </div>
      )}
      <p className="source-lead">
        {problems === 0 ? t("website.lead.none") : <T k={problems === 1 ? "website.lead.problems_one" : "website.lead.problems_other"} vars={{ n: fmt.number(problems) }} />}
      </p>

      <div className="site-groups">
        <Findings title={t("website.group.access")} findings={access} />
        <Findings title={t("website.group.details")} findings={details} />
      </div>

      <section className="card table-scroll" aria-labelledby="site-crawlers-title">
        <h2 id="site-crawlers-title">{t("website.crawlers.title")}</h2>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t("website.crawlers.name")}</th>
              <th scope="col">{t("website.crawlers.owner")}</th>
              <th scope="col">{t("website.crawlers.purpose")}</th>
              <th scope="col">{t("website.crawlers.access")}</th>
            </tr>
          </thead>
          <tbody>
            {check.crawlers.map((c) => (
              <tr key={c.token}>
                <th scope="row">{c.token}</th>
                <td>{c.owner}</td>
                <td>{t(`website.purpose.${c.purpose}`)}</td>
                <td>{t(c.allowed === null ? "website.crawlers.unknown" : c.allowed ? "website.crawlers.yes" : "website.crawlers.no")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p className="muted small site-pages">
        {t("website.pages.title")}: {check.pages.map((p) => p.url).join(", ")}
      </p>
      <p className="muted small">{t("website.limits")}</p>
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const STATUS_KEY = {
  ok: "website.status.ok",
  problem: "website.status.problem",
  warning: "website.status.warning",
  info: "website.status.info",
  unknown: "website.status.unknown",
} as const;

function Findings({ title, findings }: { title: string; findings: WebsiteFinding[] }) {
  const t = useT();
  return (
    <section className="card">
      <h2>{title}</h2>
      <ul className="site-findings">
        {findings.map((f) => (
          <li key={f.check}>
            <span className={`badge ${TONE[f.status]}`}>{t(STATUS_KEY[f.status])}</span>
            <span>{sentence(f, t)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
