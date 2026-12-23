import type { LanguageContrast } from "../../api/types";
import { T, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { onTrack, signed } from "./languageModel";

const VERDICT: Record<LanguageContrast["verdict"], MessageKey> = {
  lower: "languages.verdict.lower",
  higher: "languages.verdict.higher",
  no_clear_difference: "languages.verdict.no_clear_difference",
  not_named: "languages.verdict.not_named",
  insufficient_data: "languages.verdict.insufficient_data",
  not_validated: "languages.verdict.not_validated",
};

/** One language against English: the verdict, and the difference with its range on a −100..100 track. */
export function ContrastRow({ contrast: c }: { contrast: LanguageContrast }) {
  const t = useT();
  const language = t(`languages.name.${c.language}`);
  const range = c.delta !== null && c.ci ? { delta: signed(c.delta), low: signed(c.ci[0], Math.floor), high: signed(c.ci[1], Math.ceil) } : null;
  return (
    <article className="card lang-contrast">
      <p className="eyebrow">{language}</p>
      <p className="lang-verdict">
        <T k={VERDICT[c.verdict]} vars={{ language }} />
      </p>
      {range && c.ci && c.delta !== null && c.verdict !== "not_named" && (
        <>
          <div className="lang-track" role="img" aria-label={t("languages.diff.aria", { language, ...range })}>
            <span className="lang-band" style={{ left: `${onTrack(c.ci[0])}%`, width: `${onTrack(c.ci[1]) - onTrack(c.ci[0])}%` }} />
            <span className="lang-zero" />
            <span className="lang-dot" style={{ left: `${onTrack(c.delta)}%` }} />
          </div>
          <p className="lang-ends muted small" aria-hidden="true">
            <span>{t("languages.diff.lower")}</span>
            <span>{t("languages.name.en")}</span>
            <span>{t("languages.diff.higher")}</span>
          </p>
          <p>{t("languages.diff.line", { ...range, n: c.questions })}</p>
          {c.mde !== null && <p className="muted small">{t("languages.diff.mde", { mde: Math.ceil(c.mde) })}</p>}
        </>
      )}
    </article>
  );
}
