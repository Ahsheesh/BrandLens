// Draws every app icon from the firefly in src/shell/firefly.ts and the colours in tokens.css. Run it after changing either:
//   node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const css = read("src/styles/tokens.css");
const colour = (name) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))[1];
const { FIREFLY } = await import(new URL("src/shell/firefly.ts", root).href);
const { box, wings, body, feelers, light } = FIREFLY;

/** `room` is how much of the square the firefly may use, `round` the corner radius, both out of 32; `line` how strong its lines are. */
function icon({ room, round, line }) {
  const [gold, hot, deep, white] = ["glow", "glow-hot", "glow-deep", "ink-hover"].map(colour);
  const stop = (at, c, o = 1) => `<stop offset="${at}" stop-color="${c}" stop-opacity="${o}"/>`;
  const wing = (w) => `<g opacity="${w.near}" fill="none" stroke="${hot}" stroke-linejoin="round" stroke-linecap="round"><path d="${w.d}" fill="url(#w)" stroke-width="${line}"/><path d="${w.veins}" stroke-width="${line * 0.55}" opacity=".7"/></g>`;
  const zoom = room / box[2];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 32 32" width="512" height="512"><defs><radialGradient id="b" cx=".46" cy=".56" r=".8">${stop(0, "#1c130a")}${stop(1, colour("night"))}</radialGradient><linearGradient id="t" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="-21" y2="4">${stop(0, white)}${stop(0.36, hot)}${stop(0.6, gold)}${stop(1, deep, 0)}</linearGradient><linearGradient id="w" gradientUnits="userSpaceOnUse" x1="3" y1="-1" x2="-12" y2="-11">${stop(0, hot, 0.8)}${stop(0.5, gold, 0.3)}${stop(1, white, 0.14)}</linearGradient></defs><rect x="-16" y="-16" width="32" height="32" rx="${round}" fill="url(#b)"/><g transform="scale(${zoom.toFixed(3)}) translate(${-(box[0] + box[2] / 2)} ${-(box[1] + box[3] / 2)}) scale(-1 1)">${[...wings].reverse().map(wing).join("")}<path d="${body}" fill="url(#t)"/><ellipse cx="${light.x}" cy="${light.y}" rx="${light.rx}" ry="${light.ry}" fill="${white}"/><path d="${feelers}" fill="none" stroke="${hot}" stroke-width="${line * 0.9}" stroke-linecap="round" opacity=".8"/></g></svg>\n`;
}

const shapes = {
  "icon.svg": icon({ room: 29, round: 8, line: 0.5 }),
  "icon-192.png": [192, icon({ room: 29, round: 8, line: 0.3 })],
  "icon-512.png": [512, icon({ room: 29, round: 8, line: 0.3 })],
  // Phones cut these two to their own shape, so they need a full square and more room round the firefly.
  "apple-touch-icon.png": [180, icon({ room: 27, round: 0, line: 0.45 })],
  "icon-maskable-512.png": [512, icon({ room: 22, round: 0, line: 0.3 })],
};

const browser = await chromium.launch();
for (const [file, shape] of Object.entries(shapes)) {
  const to = new URL(`public/${file}`, root);
  if (typeof shape === "string") writeFileSync(to, shape);
  else {
    const [size, svg] = shape;
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
    await page.screenshot({ path: to.pathname, omitBackground: true });
    await page.close();
  }
}
await browser.close();
