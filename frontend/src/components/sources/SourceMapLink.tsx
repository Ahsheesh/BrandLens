import { useT } from "../../i18n";
import { sourcesHref } from "../module/modules";
import { TransitionLink } from "../module/transition";

/** The way into the Source Map from Gaps & evidence. */
export function SourceMapLink({ brandKey }: { brandKey: string }) {
  const t = useT();
  return (
    <section className="card source-link" aria-labelledby="source-link-title">
      <div>
        <p className="eyebrow">{t("sources.title")}</p>
        <h2 id="source-link-title">{t("sources.link.title")}</h2>
        <p>{t("sources.link.body")}</p>
      </div>
      <TransitionLink to={sourcesHref(brandKey)} className="btn btn-secondary">
        {t("sources.link.cta")}
      </TransitionLink>
    </section>
  );
}
