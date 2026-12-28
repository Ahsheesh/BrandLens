// The questions a new business will be asked, worked out while the owner types. Mirrors
// backend/src/app/querysets/templates.py (the unnamed templates, their slot counts and order) and
// brands/registry.py `_config_from_spec` (the stand-ins for empty lists). The server's list is the
// real one and is shown after saving. Pure.
import { clean, splitList } from "../../components/brandinfo/listFields";
import type { FieldId, Values } from "./validate";

/** Where each kind of question sits on the tree: each answer grows branches in its own arc. */
export const ARCS = {
  audiences: { from: 0, size: 4 },
  jobs: { from: 4, size: 4 },
  competitors: { from: 8, size: 3 },
  attribute: { from: 11, size: 3 },
  cities: { from: 14, size: 3 },
  task: { from: 17, size: 1 },
} as const;
export type ArcId = keyof typeof ARCS;
export const PLACES = 18;

const ATTRIBUTES = ["most affordable", "fastest", "easiest"];

/** One entry per branch; null is a place no question fills yet. */
export function previewQuestions(values: Values): (string | null)[] {
  const out: (string | null)[] = Array.from({ length: PLACES }, () => null);
  const category = clean(values.category);
  if (!category) return out;
  const seen = new Set<string>();
  const fill = (arc: ArcId, texts: string[]) => {
    let at = 0;
    for (const text of texts) {
      if (at >= ARCS[arc].size) break;
      if (seen.has(text)) continue;
      seen.add(text);
      out[ARCS[arc].from + at++] = text;
    }
  };
  const or = (items: string[], stand: string) => (items.length ? items : [stand]);
  // The server's order, so that a repeated question is dropped from the same place.
  fill("audiences", or(splitList(values.audiences), "everyday customers").map((a) => `best ${category} for ${a}`));
  fill("jobs", or(splitList(values.jobs), `find a good ${category}`).map((j) => `how do I ${j}`));
  fill("competitors", splitList(values.competitors).map((c) => `alternatives to ${c}`));
  fill("attribute", ATTRIBUTES.map((a) => `${a} ${category}`));
  fill("cities", splitList(values.cities).map((c) => `${category} in ${c}`));
  fill("task", [`who should I hire to help me choose a ${category}`]);
  return out;
}

export const arcOf: Partial<Record<FieldId, ArcId>> = { audiences: "audiences", jobs: "jobs", competitors: "competitors", cities: "cities" };

export const arcPlaces = (arc: ArcId): number[] => Array.from({ length: ARCS[arc].size }, (_, i) => ARCS[arc].from + i);

export const arcAt = (place: number): ArcId => (Object.keys(ARCS) as ArcId[]).find((a) => place >= ARCS[a].from && place < ARCS[a].from + ARCS[a].size) ?? "task";

type Kind = "food" | "eyes" | "beauty" | "other";

function kindOf(text: string): Kind {
  const s = text.toLowerCase();
  if (/\b(pav|snack|food|cafe|café|bakery|sweet|restaurant|tea|coffee|pizza|dosa|juice|caterer|catering|biryani|ice cream)/.test(s)) return "food";
  if (/\b(optic|eye|spectacle|glasses|lens)/.test(s)) return "eyes";
  if (/\b(salon|beauty|perfume|spa|barber|parlour|cosmetic|fragrance)/.test(s)) return "beauty";
  return "other";
}

const CATEGORIES: [RegExp, string][] = [
  [/vada ?pav/i, "vada pav outlet"],
  [/optic/i, "optician"],
  [/bak(ery|ers|es)/i, "bakery"],
  [/sweets?\b|mithai/i, "sweet shop"],
  [/caf[eé]/i, "café"],
  [/salon|parlour/i, "salon"],
  [/perfume|fragrance|attar/i, "perfume brand"],
  [/tailor/i, "tailor"],
  [/pharma|medical|chemist/i, "pharmacy"],
  [/restaurant|kitchen|dhaba/i, "restaurant"],
  [/jewel/i, "jeweller"],
  [/cycle|bike/i, "bike shop"],
];
const COMMON = ["bakery", "optician", "salon", "restaurant", "sweet shop", "pharmacy", "tailor"];

const AUDIENCES: Record<Kind, string[]> = {
  food: ["students", "office-goers", "families", "tourists", "late-night eaters"],
  eyes: ["families", "senior citizens", "school children", "office workers"],
  beauty: ["young professionals", "brides", "students", "men"],
  other: ["families", "students", "office-goers", "senior citizens", "tourists"],
};

/** Words that would make the name a shorter nickname if dropped. */
const TRADE = /\s+(vada ?pav|opticians?|opticals|bakery|sweets?|salon|caf[eé]|restaurant|stores?|shop|centre|center|perfumes?|jewellers?|tailors?|& co\.?)$/i;

/** A list field is kept as one comma-separated string; this adds to it without repeats. */
export const joinList = (value: string, more: string) => splitList(`${value},${more}`).join(",");

/** Things to tap. Generic, or cut from the owner's own words; nothing made up about the business. */
export function suggestions(field: FieldId, values: Values): string[] {
  const name = clean(values.name);
  const category = clean(values.category);
  const kind = kindOf(`${category} ${name}`);
  let list: string[] = [];
  if (field === "category") {
    const fromName = CATEGORIES.filter(([re]) => re.test(name)).map(([, c]) => c);
    list = [...new Set([...fromName, ...COMMON])].slice(0, 6);
  } else if (field === "audiences") list = AUDIENCES[kind];
  else if (field === "jobs") {
    list =
      kind === "food"
        ? ["get a quick, tasty bite", "find a filling breakfast on a budget", "order food for an office party"]
        : kind === "eyes"
          ? ["get my eyes tested", "get new glasses made", "find frames that suit my face"]
          : category
            ? [`find an affordable ${category}`, `choose the right ${category}`, `find a ${category} I can trust`]
            : [];
  } else if (field === "aliases") {
    const bare = name.replace(TRADE, "").replace(/^the\s+/i, "");
    list = bare.length > 2 && bare.toLowerCase() !== name.toLowerCase() ? [bare] : [];
  }
  // "cafe" is "café".
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const have = new Set(splitList(values[field]).map(plain));
  return list.filter((s) => !have.has(plain(s)));
}

/** Which step a refusal from the server belongs to, read from the field it names. */
export function fieldOfError(message: string): FieldId | null {
  if (/already (exists|have|taken)/i.test(message)) return "name";
  const m = /(?:^|['"\s.])(name|category|cities|competitors|audiences|jobs_to_be_done|aliases)(?=['":\s])/i.exec(message);
  if (!m) return null;
  return m[1] === "jobs_to_be_done" ? "jobs" : (m[1] as FieldId);
}
