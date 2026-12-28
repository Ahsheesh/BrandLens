import { Check, Minus } from "lucide-react";
import type { SiteCode, WebsiteCheck, WebsiteFinding } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { CopyButton } from "../campaign/WebsiteText";
import { factsHref } from "../module/modules";
import { TransitionLink } from "../module/transition";
import { Fold } from "../ui/Fold";
import { sorted, words } from "./websiteModel";

/** What one reading of the site found: what to change, a letter for whoever looks after the site, and the rest. */
export function SiteResult({ brandKey, check, code }: { brandKey: string; check: WebsiteCheck; code: SiteCode }) {
  const t = useT();
  const fmt = useFormat();
  const { toFix, passed, other } = sorted(check.findings);

  return (
    <>
      {toFix.length > 0 && (
        <section className="panel" aria-labelledby="site-fix-title">
          <h2 id="site-fix-title">{t("website.fix.title")}</h2>
          <ol className="numbered">
            {toFix.map((f) => (
              <Fix key={f.check} f={f} brandKey={brandKey} hasCode={!!code.business} />
            ))}
          </ol>
        </section>
      )}
      {/* A made-up site's faults are not to be sent to anyone. */}
      {toFix.length > 0 && check.data_origin !== "synthetic" && <Send check={check} code={code} toFix={toFix} />}

      <div>
        {passed.length > 0 && (
          <Fold title={t.n("website.passed", passed.length, { n: fmt.number(passed.length) })}>
            <ul className="ticks">
              {passed.map((f) => (
                <li key={f.check}>
                  <Check size={18} aria-hidden="true" />
                  {words(f, t).title}
                </li>
              ))}
            </ul>
          </Fold>
        )}
        {other.length > 0 && (
          <Fold title={t("website.other.title")}>
            <ul className="ticks">
              {other.map((f) => {
                const w = words(f, t);
                return (
                  <li key={f.check}>
                    <Minus size={18} aria-hidden="true" />
                    <span>
                      {w.title} {w.means}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Fold>
        )}
      </div>

      <Details block>
        <section className="panel" aria-labelledby="site-crawlers-title">
          <h2 id="site-crawlers-title">{t("website.crawlers.title")}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="site-crawlers-title">
            <table>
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
          </div>
          <p className="small">
            {t("website.pages.title")}: {check.pages.map((p) => p.url).join(", ")}
          </p>
          <p className="small">{t("website.limits")}</p>
        </section>
      </Details>
    </>
  );
}

function Fix({ f, brandKey, hasCode }: { f: WebsiteFinding; brandKey: string; hasCode: boolean }) {
  const t = useT();
  const w = words(f, t);
  const needsFacts = f.check === "markup_facts" || (f.check === "markup" && !hasCode);
  return (
    <li>
      <h3>
        {w.title} {f.status === "warning" && <span className="chip">{t("website.fix.warning")}</span>}
      </h3>
      <p>{w.means}</p>
      <p className="site-fix">
        <b>{t("website.fix.how")}: </b>
        {w.fix}
      </p>
      {needsFacts ? (
        <TransitionLink to={factsHref(brandKey)} className="link-quiet">
          {t("website.fix.facts")}
        </TransitionLink>
      ) : (
        f.check === "markup" && (
          <a className="link-quiet" href="#site-code">
            {t("website.fix.code")}
          </a>
        )
      )}
    </li>
  );
}

/** The changes as one letter to whoever looks after the site. */
function Send({ check, code, toFix }: { check: WebsiteCheck; code: SiteCode; toFix: WebsiteFinding[] }) {
  const t = useT();
  const labelled = check.findings.some((f) => f.check === "markup" && f.status === "ok");
  const needsCode = !labelled && !!code.business;
  const message = [
    t("website.send.hello", { site: check.final_url }),
    toFix.map((f, i) => `${i + 1}. ${words(f, t).title}. ${words(f, t).fix}`).join("\n"),
    needsCode ? `${t("website.send.code")}\n\n${code.business}` : null,
    t("website.send.thanks"),
  ]
    .filter(Boolean)
    .join("\n\n");

  return (
    <section className="panel" aria-labelledby="site-send-title">
      <h2 id="site-send-title">{t("website.send.title")}</h2>
      <div className="paper-block">
        <div className="laid letter" tabIndex={0} role="group" aria-labelledby="site-send-title">
          <p>{message}</p>
        </div>
      </div>
      <div className="check-buttons">
        <CopyButton text={message} label={t("website.send.copy")} primary />
        {typeof navigator.share === "function" && (
          <button type="button" className="btn btn-secondary" onClick={() => navigator.share({ text: message }).catch(() => {})}>
            {t("website.send.share")}
          </button>
        )}
      </div>
    </section>
  );
}
