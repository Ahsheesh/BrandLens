// The job itself: write it for me, or how to do it by hand. Once something is written, CampaignStage takes over.
import { useState } from "react";
import type { Campaign } from "../../api/types";
import { TransitionLink } from "../../components/module/transition";
import { T, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { CampaignStage } from "./CampaignStage";
import type { MoveWords } from "./words";

export interface AutopilotProps {
  brandKey: string;
  brandName: string;
  words: MoveWords;
  position: number;
  total: number;
  campaign: Campaign | null;
  creating: boolean;
  onWrite: () => void;
  onSkip: () => void;
  onDone: () => void;
  onCampaign: (c: Campaign) => void;
}

export function Autopilot(p: AutopilotProps) {
  return (
    <section className="job" aria-label={p.words.title}>
      {p.campaign ? (
        <CampaignStage
          key={p.campaign.campaign_id}
          brandKey={p.brandKey}
          brandName={p.brandName}
          campaignId={p.campaign.campaign_id}
          onCampaign={p.onCampaign}
          onRetry={p.onWrite}
          retrying={p.creating}
          onDone={p.onDone}
          onSkip={p.onSkip}
        />
      ) : (
        <Start {...p} />
      )}
    </section>
  );
}

function Start({ words, position, total, creating, onWrite, onSkip }: AutopilotProps) {
  const t = useT();
  const [own, setOwn] = useState(false);
  return (
    <>
      <ul className="job-facts">
        {total > 1 && <li className="num">{t("fixes.move", { n: position, total })}</li>}
        <li>{words.gain}</li>
        <li>{words.effort}</li>
      </ul>
      <div className="check-buttons">
        <button type="button" className="btn btn-primary btn-big" onClick={onWrite} aria-busy={creating || undefined} disabled={creating}>
          {creating ? t("fixes.starting") : t("fixes.write")}
        </button>
        <button type="button" className="btn btn-ghost btn-big" onClick={onSkip}>
          {t("fixes.skip")}
        </button>
      </div>
      <p className="muted">{t("fixes.promise")}</p>
      <div className="job-links">
        <button type="button" className="link-quiet" aria-expanded={own} onClick={() => setOwn(!own)}>
          {t("fixes.myself")}
        </button>
        <TransitionLink className="link-quiet" to={words.evidenceHref}>
          {t("fixes.answers")}
        </TransitionLink>
      </div>
      {own && (
        <ol className="numbered">
          {words.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      <Details block>
        <div className="job-reasons small">
          {words.detail && <p>{words.detail}</p>}
          {words.english && <p lang="en">{words.english}</p>}
          {words.reasoning.map((r) => (
            <p key={r.key}>
              <T k={r.key} vars={r.vars} />
            </p>
          ))}
        </div>
      </Details>
    </>
  );
}
