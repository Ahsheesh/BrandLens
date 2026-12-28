import { useState } from "react";
import { startSourceCheck } from "../../api/client";
import type { SourceService } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { CheckCard, ServicePicker } from "../checks/CheckCard";
import { useCheckJob } from "../checks/useCheckJob";

/** Starts a source check, shows its progress and picks up one already running for the brand. */
export function SourceCheckPanel({
  brandKey,
  services,
  questionCount,
  hasCheck,
  onDone,
}: {
  brandKey: string;
  services: SourceService[];
  questionCount: number;
  hasCheck: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const [chosen, setChosen] = useState<string | null>(null);
  const [samples, setSamples] = useState(1);
  const check = useCheckJob(brandKey, "source_check", onDone);

  // A real service first, when one has its key; practice data otherwise.
  const service =
    services.find((s) => s.provider_id === chosen) ?? services.find((s) => s.live && s.configured) ?? services.find((s) => !s.live);

  return (
    <CheckCard check={check} runningText={t("sources.run.running")} titleId="source-run-title">
      <h2 id="source-run-title">{t(hasCheck ? "sources.run.titleAgain" : "sources.run.titleFirst")}</h2>
      <p>{t("sources.run.intro")}</p>
      <div className="check-options">
        <ServicePicker
          services={services}
          value={service?.provider_id ?? ""}
          onChange={setChosen}
          samples={samples}
          onSamples={setSamples}
          labels={{
            service: t("sources.run.service"),
            practice: t("sources.run.practice"),
            needsKey: (s) => t("sources.run.needsKey", { service: s }),
            samples: t("sources.run.samples"),
          }}
        />
      </div>
      <div className="check-buttons">
        <button
          type="button"
          className={`btn ${hasCheck ? "btn-secondary" : "btn-primary"}`}
          disabled={check.busy || !service || questionCount === 0}
          onClick={() => service && check.start(() => startSourceCheck(brandKey, { provider_id: service.provider_id, samples }))}
        >
          {t(service?.live ? "sources.run.start" : "sources.run.startPractice")}
        </button>
      </div>
      <p className="small">
        {questionCount === 0
          ? t("sources.run.noQuestions")
          : service?.live
            ? t("sources.run.cost", { questions: fmt.number(questionCount), samples: fmt.number(samples), requests: fmt.number(questionCount * samples) })
            : t("sources.run.practiceNote")}
        {service?.provider_id === "tavily-groq" && <> {t("sources.note.tavily")}</>}
      </p>
    </CheckCard>
  );
}
