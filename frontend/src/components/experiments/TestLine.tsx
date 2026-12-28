// How far a test has got: a small tree lights up at every step that is done.
import type { ReactNode } from "react";
import { FlatTree } from "../../tree/FlatTree";
import type { BranchLook } from "../../tree/stage";
import { useT } from "../../i18n";
import type { Step } from "./experimentModel";

const small = (lit: number): BranchLook[] => Array.from({ length: 5 }, () => ({ lit, whose: 0, focus: 0, shed: 0, hope: 0, heard: 0 }));
const LOOKS: Record<Step["state"], BranchLook[]> = { done: small(1), current: small(0.45), todo: small(0) };

export function TestLine({ steps, label }: { steps: (Step & { detail: ReactNode })[]; label?: string }) {
  const t = useT();
  return (
    <ol className="test-line" aria-label={label}>
      {steps.map((s) => (
        <li key={s.id} data-state={s.state} aria-current={s.state === "current" ? "step" : undefined}>
          <FlatTree branches={LOOKS[s.state]} />
          <b>
            {t(`experiments.step.${s.id}`)}
            {s.state !== "todo" && <span className="sr-only"> {t(`experiments.step.${s.state}`)}</span>}
          </b>
          <span className="small">{s.detail}</span>
        </li>
      ))}
    </ol>
  );
}
