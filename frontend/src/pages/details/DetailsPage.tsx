// Details: who you are, what is true about you, what we ask, and where you post. Four short pages under one address; the
// ones you aren't looking at stay alive, so nothing you typed is lost.
import NumberFlow from "@number-flow/react";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BrandStage } from "../../brand/BrandStage";
import { useLatestView } from "../../brand/useView";
import { ConnectedAccounts } from "../../components/accounts/ConnectedAccounts";
import { CoverageMatrix } from "../../components/brandinfo/CoverageMatrix";
import { ProfilePanel } from "../../components/brandinfo/ProfilePanel";
import { DeleteBusiness } from "../../components/DeleteBusiness";
import { ModuleShell } from "../../components/module/ModuleShell";
import { QuestionEditor } from "../../components/questions/QuestionEditor";
import { FactsPanel } from "../../components/truth/FactsPanel";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { useBrandData } from "../brand/BrandContext";
import { questionBranches } from "./branches";
import type { Asked } from "./branches";
import "../../styles/details.css";

type Part = "profile" | "facts" | "questions" | "accounts";
const PARTS: { id: Part; tab: MessageKey; title: MessageKey; sub: MessageKey }[] = [
  { id: "profile", tab: "brandinfo.page.profile", title: "brandinfo.profile.title", sub: "brandinfo.profile.sub" },
  { id: "facts", tab: "brandinfo.page.facts", title: "brandinfo.facts.title", sub: "brandinfo.facts.sub" },
  { id: "questions", tab: "brandinfo.page.questions", title: "brandinfo.page.questionsTitle", sub: "brandinfo.page.questionsSub" },
  { id: "accounts", tab: "brandinfo.page.accounts", title: "brandinfo.accounts.title", sub: "brandinfo.accounts.sub" },
];

function Wall({ asked }: { asked: Asked[] | null }) {
  const t = useT();
  const { questions } = useBrandData();
  const { view } = useLatestView();
  const shown = useMemo(() => asked ?? (questions?.questions ?? []).filter((q) => !q.names_brand), [asked, questions]);
  const { model, shed, hoped, lit } = useMemo(() => questionBranches(view?.model ?? null, shown), [view, shown]);
  const count = shown.filter((q) => q.enabled).length;
  if (!view) return <BrandStage />;
  return (
    <BrandStage model={model} shed={shed} hoped={hoped}>
      <p className="label-score">
        <b>
          <NumberFlow value={count} />
        </b>
        <span>
          <span>{t.n("brandinfo.wall.questions", count)}</span>
          <span>{t("brandinfo.wall.named", { n: lit })}</span>
        </span>
      </p>
    </BrandStage>
  );
}

export function DetailsPage() {
  const t = useT();
  const navigate = useNavigate();
  const { brandKey, brandName, profile, questions } = useBrandData();
  const { hash, pathname } = useLocation();
  const [asked, setAsked] = useState<Asked[] | null>(null);
  const here = PARTS.find((p) => `#${p.id}` === hash) ?? PARTS[0];

  const body: Record<Part, ReactNode> = {
    profile: (
      <>
        <ProfilePanel />
        {profile && !profile.is_pilot && (
          <div className="last-thing">
            <p>
              <b>{t("brandinfo.page.deleteTitle")}</b> {t("brandinfo.page.deleteSub")}
            </p>
            <DeleteBusiness brandKey={brandKey} name={brandName} trigger={t("brandinfo.page.delete")} triggerClass="btn btn-secondary" onDeleted={() => navigate("/app")} />
          </div>
        )}
      </>
    ),
    facts: <FactsPanel />,
    questions: (
      <>
        <QuestionEditor onAsked={setAsked} />
        {questions && profile && (
          <Details>
            <section className="panel">
              <h2>{t("brandinfo.coverage.title")}</h2>
              <CoverageMatrix questions={questions.questions} cities={profile.cities} />
            </section>
          </Details>
        )}
      </>
    ),
    accounts: <ConnectedAccounts brandKey={brandKey} />,
  };

  return (
    <ModuleShell
      section="details"
      title={t(here.title)}
      blurb={t(here.sub)}
      wall={<Wall asked={asked} />}
      tabs={PARTS.map((p) => ({ to: `${pathname}#${p.id}`, label: t(p.tab), current: p === here }))}
    >
      {PARTS.map((p) => (
        <div key={p.id} className="part" hidden={p !== here}>
          {body[p.id]}
        </div>
      ))}
    </ModuleShell>
  );
}
