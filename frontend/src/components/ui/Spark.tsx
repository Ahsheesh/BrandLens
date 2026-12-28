// A line of past scores, small enough for a card: a stem that grew from the first check, with today at its tip.
export function Spark({ values, className = "" }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const top = Math.max(...values, 1) * 1.15;
  const pts = values.map((v, i): [number, number] => [(i / (values.length - 1)) * 100, 100 - (v / top) * 88 - 6]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  return (
    <span className={`spark ${className}`} aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <path d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <i style={{ top: `${pts[pts.length - 1][1]}%` }} />
    </span>
  );
}
