import type { CSSProperties } from "react";

/** A page writing itself, while the server does the writing. */
export function BlankLetter() {
  return (
    <div className="laid letter" aria-hidden="true">
      {[46, 92, 100, 78, 96, 34].map((wide, i) => (
        <i key={i} style={{ width: `${wide}%`, "--i": i } as CSSProperties} />
      ))}
    </div>
  );
}
