// The firefly on the browser tab lights up a little more with every answer, so you can leave the page while a check runs.
import { FIREFLY } from "../../shell/firefly";

const SIZE = 64;

export function setTabProgress(share: number | null) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  link.dataset.original ??= link.getAttribute("href") ?? "";
  if (share === null) {
    link.setAttribute("href", link.dataset.original);
    link.type = "image/svg+xml";
    return;
  }
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d");
  if (!g) return;
  const lit = Math.max(0, Math.min(1, share));
  const css = getComputedStyle(document.documentElement);
  const colour = (name: string) => css.getPropertyValue(name).trim();
  const { box, wings, body } = FIREFLY;

  g.fillStyle = colour("--night");
  g.beginPath();
  g.roundRect(0, 0, SIZE, SIZE, 15);
  g.fill();
  const zoom = (SIZE * 0.92) / box[2];
  g.translate(SIZE / 2 - (box[0] + box[2] / 2) * zoom, SIZE / 2 - (box[1] + box[3] / 2) * zoom);
  g.scale(-zoom, zoom);

  g.fillStyle = colour("--ink");
  for (const w of wings) {
    g.globalAlpha = w.near * 0.85;
    g.fill(new Path2D(w.d));
  }
  // Its body fills with light, from the end of its trail to its head.
  const whole = new Path2D(body);
  g.globalAlpha = 1;
  g.fillStyle = colour("--wire");
  g.fill(whole);
  g.save();
  g.clip(whole);
  g.fillStyle = colour("--glow");
  g.fillRect(-22, -4, 33 * lit, 12);
  g.restore();

  link.type = "image/png";
  link.setAttribute("href", c.toDataURL("image/png"));
}
