#!/usr/bin/env node
// Colours and timings come from the design system: no style sheet but tokens.css may write a colour or a
// duration itself. Add a token there instead. Run by `npm run lint`.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const STYLES = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "styles");
const SHEETS = readdirSync(STYLES).filter((f) => f.endsWith(".css") && f !== "tokens.css");
const RAW = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(|(?<![\w-])\d*\.?\d+m?s\b/g;

const problems = [];
for (const sheet of SHEETS) {
  const lines = readFileSync(join(STYLES, sheet), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .split("\n");
  lines.forEach((line, i) => {
    // 0s and 1ms are how an animation is switched off, not a timing anyone chose.
    for (const hit of (line.match(RAW) ?? []).filter((h) => !/^(0m?s|1ms)$/.test(h))) problems.push(`src/styles/${sheet}:${i + 1}: raw value "${hit}"; use a token from tokens.css`);
  });
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`check-design: OK (${SHEETS.length} sheets)`);
