#!/usr/bin/env node
// Translation guard. It fails on English strings nothing references, on jargon in the everyday
// screens, on an English string that Hindi or Marathi is missing (or keeps after English dropped it), and on a
// translation whose {placeholders} or ** bold markers differ from the English.
// A key counts as used when its full string appears in the code, when a template literal such as
// `dashboard.gaps.type.${k}` covers its prefix, or when it is a plural variant of a used key.
// Run by `npm run lint`. Exits 1 on any problem.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const I18N = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "i18n");
const SRC = join(I18N, "..");
// Every namespace is a file in i18n/en.
const NAMESPACES = readdirSync(join(I18N, "en"))
  .filter((f) => f.endsWith(".ts"))
  .map((f) => f.slice(0, -3))
  .sort();
const TRANSLATIONS = ["hi", "mr"];

// Screens a shop owner reads first use everyday words. "proof." keys explain the method and may not.
const EVERYDAY = ["app", "answers", "fixes", "rivals", "analysis", "live", "setup", "brands", "settings", "story", "landing"];
const HARD_WORDS = /visibility index|\bgaps?\b|recommendation|competitor|share of voice|\bprovider|snapshot|observation|\bprompts?\b|confidence interval/i;

/** Evaluates the object literal of `export const <ns> ... = { ... }` (comments and trailing commas are fine). */
function loadDict(lang, ns) {
  const file = join(I18N, lang, `${ns}.ts`);
  const src = readFileSync(file, "utf8");
  const decl = src.search(new RegExp(`export const ${ns}\\b`));
  if (decl < 0) throw new Error(`${file}: no "export const ${ns}"`);
  const open = src.indexOf("{", src.indexOf("=", decl));
  const close = src.lastIndexOf("}");
  if (open < 0 || close < open) throw new Error(`${file}: can't find the object literal`);
  const dict = new Function(`return (${src.slice(open, close + 1)});`)();
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v !== "string") throw new Error(`${file}: "${k}" is not a string`);
  }
  return { file: join("src", "i18n", lang, `${ns}.ts`), dict };
}

const placeholders = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join(" ");
const boldCount = (s) => s.split("**").length - 1;

const problems = [];
for (const ns of NAMESPACES) {
  const en = loadDict("en", ns).dict;
  if (EVERYDAY.includes(ns)) {
    for (const [key, value] of Object.entries(en)) {
      const hard = !key.startsWith("proof.") && value.match(HARD_WORDS);
      if (hard) problems.push(`src/i18n/en/${ns}.ts: "${key}" says "${hard[0]}"; use an everyday word`);
    }
  }
  for (const lang of TRANSLATIONS) {
    if (!existsSync(join(I18N, lang, `${ns}.ts`))) {
      problems.push(`src/i18n/${lang}/${ns}.ts: missing; every English namespace needs one`);
      continue;
    }
    const { file, dict } = loadDict(lang, ns);
    for (const key of Object.keys(en)) if (!(key in dict)) problems.push(`${file}: missing "${key}"`);
    for (const key of Object.keys(dict)) {
      if (!(key in en)) {
        problems.push(`${file}: "${key}" is not in English any more`);
        continue;
      }
      const want = placeholders(en[key]);
      const got = placeholders(dict[key]);
      if (want !== got) problems.push(`${file}: "${key}" placeholders {${got}} ≠ English {${want}}`);
      if (boldCount(en[key]) !== boldCount(dict[key])) {
        problems.push(`${file}: "${key}" has ${boldCount(dict[key])} ** markers, English has ${boldCount(en[key])}`);
      }
    }
  }
}

// ---- unused English keys ----
function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (full === I18N) continue;
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}
const code = sourceFiles(SRC).map((f) => readFileSync(f, "utf8")).join("\n");
// `a.b.${x}` → prefix "a.b." covers every key under it.
const prefixes = [...code.matchAll(/[`"']([\w.]+\.)\$\{/g)].map((m) => m[1]);
const used = (full) => {
  const base = full.replace(/_(one|other|few|many|zero|two)$/, "");
  return code.includes(`"${full}"`) || code.includes(`"${base}"`) || code.includes(`'${base}'`) || code.includes(`\`${base}\``) || prefixes.some((p) => full.startsWith(p));
};
for (const ns of NAMESPACES) {
  const { file, dict } = loadDict("en", ns);
  for (const key of Object.keys(dict)) {
    if (!used(`${ns}.${key}`)) problems.push(`${file}: unused key "${key}" (nothing references ${ns}.${key})`);
  }
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length}):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`i18n check passed (${NAMESPACES.length} namespaces).`);
