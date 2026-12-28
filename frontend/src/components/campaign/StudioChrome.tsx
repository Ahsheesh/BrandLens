import { Check } from "lucide-react";
import type { Job } from "../../api/types";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { generationStage } from "./studioFlow";
import type { GenStage } from "./studioFlow";

const GEN_STEPS: { stage: Exclude<GenStage, "queued" | "done">; key: MessageKey }[] = [
  { stage: "copy", key: "board.campaign.gen.copy" },
  { stage: "images", key: "board.campaign.gen.images" },
  { stage: "saving", key: "board.campaign.gen.saving" },
];

/** A post being written: each part is ticked when the server says that it is done. */
export function Generating({ job }: { job: Job | null }) {
  const t = useT();
  const g = generationStage(job);
  const at = g.stage === "queued" ? -1 : g.stage === "done" ? GEN_STEPS.length : GEN_STEPS.findIndex((s) => s.stage === g.stage);
  return (
    <div className="panel" role="status" aria-live="polite">
      <ol className="writing">
        {GEN_STEPS.map((s, i) => (
          <li key={s.stage} data-state={i < at ? "done" : i === at ? "now" : "todo"}>
            <span aria-hidden="true">{i < at && <Check size={16} strokeWidth={3} />}</span>
            {s.stage === "images" && i === at && g.image && g.images ? t("board.campaign.gen.imagesN", { i: g.image, n: g.images }) : t(s.key)}
          </li>
        ))}
      </ol>
      <p>{t("board.campaign.generating.body")}</p>
    </div>
  );
}
