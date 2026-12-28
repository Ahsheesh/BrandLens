#!/usr/bin/env node
// The landing page's budget: the code it needs before it can be used, compressed, must stay under
// 170 KB. That is what index.html loads plus what the landing route pulls in statically; the glass
// renderer and smooth scrolling load afterwards and don't count. Run after `npm run build`.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET_KB = 170;
const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const manifest = JSON.parse(readFileSync(join(DIST, ".vite", "manifest.json"), "utf8"));

const files = new Set();
const visit = (key) => {
  const chunk = manifest[key];
  if (!chunk) throw new Error(`check-size: "${key}" is not in the build manifest`);
  if (files.has(chunk.file)) return;
  files.add(chunk.file);
  for (const dep of chunk.imports ?? []) visit(dep);
};
visit("index.html");
visit("src/pages/landing/LandingPage.tsx");

const kb = [...files].reduce((sum, f) => sum + gzipSync(readFileSync(join(DIST, f))).length, 0) / 1024;
if (kb > BUDGET_KB) {
  console.error(`check-size: the landing page needs ${kb.toFixed(1)} KB of code, over the ${BUDGET_KB} KB budget.`);
  process.exit(1);
}
console.log(`check-size: OK (${kb.toFixed(1)} of ${BUDGET_KB} KB)`);
