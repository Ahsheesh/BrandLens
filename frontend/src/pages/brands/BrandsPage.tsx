// Every business. Yours come first, with a place to add another; the samples have a page of their own below.
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { listBrands } from "../../api/client";
import { useAsync } from "../../api/useAsync";
import { connectReasonKey, parseConnectReturn, platformKey, stripConnectParams } from "../../components/accounts/accountsModel";
import { peekBrands, rememberBrands } from "../../components/hub/brandCache";
import { NameForm } from "../../components/NameForm";
import { toast } from "../../components/Toaster";
import { POSES } from "../../tree/looks";
import { blankTree } from "../../tree/model";
import { Portrait } from "../../tree/Portrait";
import type { Paper, BranchLook } from "../../tree/stage";
import { useT } from "../../i18n";
import { PageError, PageLoading } from "../PageState";
import { BrandCard } from "./BrandCard";
import "../../styles/brands.css";

const NEW = blankTree(12);
/** Next to each other, and next to the ground they stand on, no two alike. */
const OWN: Paper[] = ["coal", "umber", "slate", "moss"];
const SAMPLES: Paper[] = ["moss", "slate", "umber"];

/** A dark tree where yours could stand, with the form that lights it: every letter of the name is a branch. */
function Seedling({ children }: { children: ReactNode }) {
  const t = useT();
  const [letters, setLetters] = useState(0);
  const branches = useMemo<BranchLook[]>(() => NEW.branches.map((_, i) => ({ lit: i < letters ? 1 : 0, whose: 0, focus: 0, shed: 0, hope: i < letters ? 0 : 1, heard: 0 })), [letters]);
  return (
    <>
      <Portrait model={NEW} branches={branches} at={[0.5, 0.46]} spread={0.86} pose={POSES.opposite} />
      <div className="add-words">
        {children}
        <p className="page-blurb">{t("brands.add.body")}</p>
        <NameForm label={t("brands.add.field")} placeholder={t("brands.add.placeholder")} cta={t("brands.add.go")} onName={(name) => setLetters(name.replace(/\s/g, "").length)} />
      </div>
    </>
  );
}

export function BrandsPage() {
  const t = useT();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [round, setRound] = useState(0);
  const state = useAsync(() => listBrands().then(rememberBrands), [round]);
  const brands = state.status === "ready" ? state.data : peekBrands();

  // A sign-in to a social account that couldn't be matched to a business comes back here: say so.
  useEffect(() => {
    const back = parseConnectReturn(search);
    if (back?.kind !== "error") return;
    const platform = t(platformKey(back.channel));
    const reason = connectReasonKey(back.reason);
    toast(reason ? t("brandinfo.accounts.returnError", { platform, reason: t(reason) }) : t("brandinfo.accounts.returnErrorPlain", { platform }));
    navigate({ pathname, search: stripConnectParams(search) }, { replace: true });
  }, [pathname, search, navigate, t]);

  if (!brands) return state.status === "error" ? <PageError detail={String(state.error)} onRetry={() => setRound((n) => n + 1)} /> : <PageLoading />;
  const yours = brands.filter((b) => !b.is_pilot);
  const samples = brands.filter((b) => b.is_pilot);

  return (
    <div className="brands">
      {yours.length ? (
        <section className="yours" aria-labelledby="yours-title">
          <header className="page-titles">
            <h1 id="yours-title">{t("brands.title")}</h1>
            <p className="page-blurb">{t("brands.blurb")}</p>
          </header>
          <div className="plant-row">
            {yours.map((b, i) => (
              <BrandCard key={b.brand_key} brand={b} paper={OWN[i % OWN.length]} onDeleted={() => setRound((n) => n + 1)} />
            ))}
            <article className="plant-card add-card" data-portrait="">
              <Seedling>
                <h2>{t("brands.add.title")}</h2>
              </Seedling>
            </article>
          </div>
        </section>
      ) : (
        <section className="first" data-portrait="">
          <Seedling>
            <h1>{t("brands.first")}</h1>
          </Seedling>
        </section>
      )}
      {samples.length > 0 && (
        <section className="samples" aria-labelledby="samples-title">
          <header>
            <h2 id="samples-title">{t("brands.samples.title")}</h2>
            <p>{t("brands.samples.blurb")}</p>
          </header>
          <div className="posters">
            {samples.map((b, i) => (
              <BrandCard key={b.brand_key} brand={b} paper={SAMPLES[i % SAMPLES.length]} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
