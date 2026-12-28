// The two choices of a check, inside the sentence that says what it does: "Put each question to [every AI] [3 times]."
import { Fragment } from "react";
import type { ChangeEvent, ReactNode } from "react";
import type { ProviderInfo } from "../../api/types";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";

const TIMES = [1, 3, 5];

function Choice({ label, value, onChange, children }: { label: string; value: string | number; onChange: (e: ChangeEvent<HTMLSelectElement>) => void; children: ReactNode }) {
  return (
    <span className="in-line">
      <select aria-label={label} value={value} onChange={onChange}>
        {children}
      </select>
    </span>
  );
}

export function AskLine({ ais, nameOf, chosen, onChoose, samples, onSamples }: { ais: ProviderInfo[]; nameOf: (id: string) => string; chosen: string; onChoose: (id: string) => void; samples: number; onSamples: (n: number) => void }) {
  const t = useT();
  const places: Record<string, ReactNode> = {
    who:
      ais.length > 1 ? (
        <Choice label={t("live.which")} value={chosen} onChange={(e) => onChoose(e.target.value)}>
          <option value="auto">{t("live.which.all")}</option>
          {ais.map((p) => (
            <option key={p.provider_id} value={p.provider_id}>
              {nameOf(p.provider_id)}
            </option>
          ))}
        </Choice>
      ) : (
        <b>{ais[0] ? nameOf(ais[0].provider_id) : t("live.which.practice")}</b>
      ),
    times: (
      <Choice label={t("live.times")} value={samples} onChange={(e) => onSamples(Number(e.target.value))}>
        {TIMES.map((n) => (
          <option key={n} value={n}>
            {t(`live.times.${n}` as MessageKey)}
          </option>
        ))}
      </Choice>
    ),
  };
  return (
    <p className="ask-line">
      {t("live.ask")
        .split(/\{(\w+)\}/)
        .map((part, i) => (
          <Fragment key={i}>{i % 2 ? places[part] : part}</Fragment>
        ))}
    </p>
  );
}
