import type { MessageKey } from "../../i18n";
import { useT } from "../../i18n";
import { languagesHref, sourcesHref, websiteHref } from "../module/modules";
import { TransitionLink } from "../module/transition";

const LINKS: { href(brandKey: string): string; name: MessageKey; title: MessageKey; body: MessageKey; cta: MessageKey }[] = [
  { href: sourcesHref, name: "sources.title", title: "sources.link.title", body: "sources.link.body", cta: "sources.link.cta" },
  { href: languagesHref, name: "languages.title", title: "languages.link.title", body: "languages.link.body", cta: "languages.link.cta" },
  { href: websiteHref, name: "website.title", title: "website.link.title", body: "website.link.body", cta: "website.link.cta" },
];

/** The ways into the separate checks from Gaps & evidence. */
export function CheckLinks({ brandKey }: { brandKey: string }) {
  const t = useT();
  return (
    <div className="check-links">
      {LINKS.map((l) => (
        <section key={l.name} className="card check-link" aria-labelledby={`link-${l.name}`}>
          <p className="eyebrow">{t(l.name)}</p>
          <h2 id={`link-${l.name}`}>{t(l.title)}</h2>
          <p>{t(l.body)}</p>
          <TransitionLink to={l.href(brandKey)} className="btn btn-secondary btn-small">
            {t(l.cta)}
          </TransitionLink>
        </section>
      ))}
    </div>
  );
}
