// One AI of a check: who it is, what it is doing, and a dot for every answer it owes. Once they have been read, each dot
// says who that answer named.
import { Check, CircleAlert, Clock } from "lucide-react";
import type { ReactNode } from "react";

/** in: it has arrived. lost: it never came back. The rest are what a read answer said. */
export type Dot = "waiting" | "in" | "lost" | "you" | "rival" | "nobody";

export function AiCard({ id, name, state, icon, dots, figure, children }: { id: string; name: string; state?: string; icon?: "done" | "slow" | "stopped"; dots: Dot[]; figure: string; children?: ReactNode }) {
  const Icon = icon === "done" ? Check : icon === "slow" ? Clock : CircleAlert;
  return (
    <li className="ai-card" data-root={id}>
      <h2>{name}</h2>
      {state && (
        <p className={`ai-state${icon ? ` is-${icon}` : ""}`}>
          {icon && <Icon size={16} aria-hidden="true" />}
          <span>{state}</span>
        </p>
      )}
      <p className="ai-figure num">{figure}</p>
      <p className={`ai-dots${dots.length > 90 ? " is-many" : ""}`} aria-hidden="true">
        {dots.map((is, i) => (
          <i key={i} data-is={is} />
        ))}
      </p>
      {children}
    </li>
  );
}
