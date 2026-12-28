// The mark: a firefly on its way. Every answer that says your name is a leaf that opens, and this is who brings the news.
import { useId } from "react";
import { FIREFLY } from "./firefly";

/** `size` is its height. */
export function Logo({ size = 34 }: { size?: number }) {
  const id = useId();
  const { box, wings, body, feelers, light } = FIREFLY;
  const fill = (name: string) => `url(#${id}${name})`;
  // The smaller it is, the stronger its lines have to be.
  const line = Math.min(0.62, Math.max(0.22, 15 / size));
  return (
    <svg className="logo" width={(size * box[2]) / box[3]} height={size} viewBox={box.join(" ")} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}t`} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="-21" y2="4">
          <stop offset="0" stopColor="var(--ink-hover)" />
          <stop offset="0.36" stopColor="var(--glow-hot)" />
          <stop offset="0.6" stopColor="var(--glow)" />
          <stop offset="1" stopColor="var(--glow-deep)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}w`} gradientUnits="userSpaceOnUse" x1="3" y1="-1" x2="-12" y2="-11">
          <stop offset="0" stopColor="var(--glow-hot)" stopOpacity="0.8" />
          <stop offset="0.5" stopColor="var(--glow)" stopOpacity="0.3" />
          <stop offset="1" stopColor="var(--ink-hover)" stopOpacity="0.14" />
        </linearGradient>
      </defs>
      <g transform="scale(-1 1)">
        {[...wings].reverse().map((w) => (
          <g key={w.d} className="logo-wing" opacity={w.near} fill="none" stroke="var(--glow-hot)" strokeLinejoin="round" strokeLinecap="round">
            <path d={w.d} fill={fill("w")} strokeWidth={line} />
            <path d={w.veins} strokeWidth={line * 0.55} opacity="0.7" />
          </g>
        ))}
        <path d={body} fill={fill("t")} />
        <ellipse className="logo-light" cx={light.x} cy={light.y} rx={light.rx} ry={light.ry} fill="var(--ink-hover)" />
        <path d={feelers} fill="none" stroke="var(--glow-hot)" strokeWidth={line * 0.9} strokeLinecap="round" opacity="0.8" />
      </g>
    </svg>
  );
}
