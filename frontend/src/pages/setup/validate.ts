// The rules for a new business's details (PRD AC-1). Checked here first; the server's 422 is the
// backstop.
import { MAX_ITEM, MAX_ITEMS, MAX_NAME, clean, hasLetters, slug, splitList } from "../../components/brandinfo/listFields";
import type { MessageKey, Vars } from "../../i18n";

export type FieldId = "name" | "category" | "cities" | "competitors" | "audiences" | "jobs" | "aliases";
export type Values = Record<FieldId, string>;
export type FieldError = { key: MessageKey; vars?: Vars };

export const EMPTY: Values = { name: "", category: "", cities: "", competitors: "", audiences: "", jobs: "", aliases: "" };
const REQUIRED: FieldId[] = ["name", "category", "cities"];
const SINGLE: FieldId[] = ["name", "category"];

export const isRequired = (id: FieldId) => REQUIRED.includes(id);

export function validateField(id: FieldId, values: Values): FieldError | undefined {
  if (SINGLE.includes(id)) {
    const v = clean(values[id]);
    if (!v) return isRequired(id) ? { key: "pages.add.err.required" } : undefined;
    if (v.length > MAX_NAME) return { key: "pages.add.err.tooLong", vars: { max: MAX_NAME } };
    if (id === "name" && !hasLetters(v)) return { key: "pages.add.err.latin" };
    return undefined;
  }
  const items = splitList(values[id]);
  if (items.length === 0) return isRequired(id) ? { key: "pages.add.err.required" } : undefined;
  const long = items.find((i) => i.length > MAX_ITEM);
  if (long) return { key: "pages.add.err.itemTooLong", vars: { item: long, max: MAX_ITEM } };
  if (items.length > MAX_ITEMS) return { key: "pages.add.err.tooMany", vars: { max: MAX_ITEMS, n: items.length } };
  if (id === "competitors") {
    const name = clean(values.name).toLowerCase();
    if (name && items.some((c) => c.toLowerCase() === name)) return { key: "pages.add.err.self" };
    const seen = new Set<string>();
    for (const c of items) {
      if (!hasLetters(c)) return { key: "pages.add.err.latin" };
      const k = slug(c) || c.toLowerCase();
      if (seen.has(k)) return { key: "pages.add.err.duplicate", vars: { item: c } };
      seen.add(k);
    }
  }
  return undefined;
}

export const toSpec = (v: Values) => ({
  name: clean(v.name),
  category: clean(v.category),
  cities: splitList(v.cities),
  competitors: splitList(v.competitors),
  audiences: splitList(v.audiences),
  jobs_to_be_done: splitList(v.jobs),
  aliases: splitList(v.aliases),
});
