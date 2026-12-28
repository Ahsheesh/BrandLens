import { useState } from "react";
import type { AnswerLang, SiteCode } from "../../api/types";
import { useT } from "../../i18n";
import { CopyButton } from "../campaign/WebsiteText";
import { factsHref } from "../module/modules";
import { TransitionLink } from "../module/transition";

/** Code to paste into the shop's own site, built only from confirmed facts. */
export function SiteCodePanel({ brandKey, code }: { brandKey: string; code: SiteCode }) {
  const t = useT();
  const [lang, setLang] = useState<AnswerLang>("en");
  const faq = code.faqs.find((f) => f.language === lang) ?? code.faqs[0];
  const missing = code.missing_facts.map((m) => t(`website.code.missing.${m}`)).join(", ");

  return (
    <section id="site-code" className="panel" aria-labelledby="site-code-title">
      <h2 id="site-code-title">{t("website.code.title")}</h2>
      <p>{t(code.business ? "website.code.intro" : "website.code.none")}</p>
      {code.business && missing && <p>{t("website.code.missing", { what: missing })}</p>}
      {(!code.business || missing) && (
        <TransitionLink to={factsHref(brandKey)} className="btn btn-secondary">
          {t("website.code.toFacts")}
        </TransitionLink>
      )}
      {code.business && <CodeBlock title={t("website.code.business")} where={t("website.code.businessWhere")} code={code.business} />}
      {faq && (
        <>
          <div className="pick" role="radiogroup" aria-label={t("website.code.language")}>
            {code.faqs.map((f) => (
              <button key={f.language} type="button" role="radio" aria-checked={f === faq} onClick={() => setLang(f.language)}>
                {t(`languages.name.${f.language}`)}
              </button>
            ))}
          </div>
          {!faq.native_checked && (
            <p className="alert alert-warn" role="note">
              {t("website.code.draft")}
            </p>
          )}
          <CodeBlock title={t("website.code.faq")} where={t("website.code.faqWhere")} code={faq.html} />
          <CodeBlock title={t("website.code.faqMachine")} where={t("website.code.faqMachineWhere")} code={faq.json_ld} />
          <p className="small">{t("website.code.test")}</p>
        </>
      )}
    </section>
  );
}

function CodeBlock({ title, where, code }: { title: string; where: string; code: string }) {
  const t = useT();
  return (
    <div className="site-block">
      <div>
        <h3>{title}</h3>
        <p>{where}</p>
      </div>
      <CopyButton text={code} label={t("website.code.copy")} />
      <pre tabIndex={0} aria-label={title}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
