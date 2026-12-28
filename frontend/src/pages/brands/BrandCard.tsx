// A business as a card with its own ground: its name, its tree, and its score under the roots.
import { ArrowRight, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { getBrand, getLatestSnapshot, peekLatestSnapshot } from "../../api/client";
import type { BrandSummary } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { useAnswers } from "../../brand/useAnswers";
import { checkView, shownScore } from "../../brand/view";
import { DeleteBusiness } from "../../components/DeleteBusiness";
import { blankTree } from "../../tree/model";
import { Portrait } from "../../tree/Portrait";
import type { Paper } from "../../tree/stage";
import { ScoreWords } from "../../tree/words";
import { useFormat, useT } from "../../i18n";
import { brandPath } from "../../shell/paths";
import { PlantLabel } from "../../shell/Split";

const capital = (s: string) => s[0]?.toUpperCase() + s.slice(1);

export function BrandCard({ brand, paper, onDeleted }: { brand: BrandSummary; paper: Paper; onDeleted?: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const latest = useAsync(() => (brand.has_data ? getLatestSnapshot(brand.brand_key) : Promise.resolve(null)), [brand.brand_key, brand.has_data]);
  const profile = useAsync(() => getBrand(brand.brand_key).catch(() => null), [brand.brand_key]);
  const snap = latest.status === "ready" ? latest.data : brand.has_data ? (peekLatestSnapshot(brand.brand_key) ?? null) : null;
  const { answers, error } = useAnswers(brand.brand_key, snap?.run_id);
  const view = useMemo(() => (snap && answers ? checkView(snap, answers, (id) => id) : null), [snap, answers]);
  const blank = useMemo(() => blankTree(brand.question_count ?? 17), [brand.question_count]);
  const about = profile.status === "ready" ? profile.data : null;
  const top = view?.rivals[0];
  const score = view?.score ?? null;
  const ahead = top?.score && top.score > (score ?? 0) ? top : null;

  return (
    <article className={`plant-card paper-${paper}`} data-portrait="">
      <Portrait
        model={view?.model ?? blank}
        at={brand.is_pilot ? [0.52, 0.47] : [0.6, 0.49]}
        spread={brand.is_pilot ? 0.94 : 0.74}
        label={view ? t("brands.tree", { name: brand.brand, named: view.counts.named, answers: view.counts.answers }) : undefined}
      />
      <header>
        <h3>
          <Link to={brandPath(brand.brand_key)}>{brand.brand}</Link>
        </h3>
        {about && <p>{about.cities.length ? t("brands.where", { category: capital(about.category), cities: about.cities.slice(0, 2).join(", ") }) : capital(about.category)}</p>}
        {snap && snap.data_origin !== "live" && <span className="chip chip-practice">{t("app.chip.practice")}</span>}
      </header>
      <PlantLabel>
        {!brand.has_data ? (
          <>
            <p className="label-question">{t("brands.never")}</p>
            <p>{t("brands.neverHint")}</p>
          </>
        ) : !view ? (
          (error || latest.status === "error") && <p>{t("brands.failed")}</p>
        ) : (
          <>
            <ScoreWords score={score} range={view.range} />
            <p className="label-ahead">
              <span className={`key ${ahead ? "key-rival" : "key-you"}`} aria-hidden="true" />
              {ahead ? t("brands.ahead", { rival: ahead.name, score: fmt.number(shownScore(ahead.score ?? 0)) }) : t("brands.aheadYou")}
            </p>
          </>
        )}
        <ArrowRight size={22} aria-hidden="true" className="plant-go" />
      </PlantLabel>
      {!brand.is_pilot && onDeleted && (
        <DeleteBusiness
          brandKey={brand.brand_key}
          name={brand.brand}
          trigger={<Trash2 size={18} aria-hidden="true" />}
          triggerClass="icon-btn plant-delete"
          triggerLabel={t("brands.delete.label", { name: brand.brand })}
          onDeleted={onDeleted}
        />
      )}
    </article>
  );
}
