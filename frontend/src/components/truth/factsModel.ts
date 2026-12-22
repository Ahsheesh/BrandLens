import type { BrandFacts, BrandFactsInput, FactCheck } from "../../api/types";
import type { Formatter, MessageKey, TFunction, Vars } from "../../i18n";
import { clean, splitList } from "../brandinfo/listFields";

// Pure logic behind the facts form and the Truth Check panel. Limits mirror backend brands/facts.py.
export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export const MAX_ROWS = 10;
export const MAX_NAME = 60;
export const MAX_ADDRESS = 200;

/** "unset" = the owner hasn't confirmed it, so it is never checked. */
export type DaysMode = "unset" | "every" | "some";

export interface PriceRow {
  item: string;
  min: string;
  max: string;
}
export interface ServiceRow {
  name: string;
  offered: boolean;
}
export interface FactsForm {
  address: string;
  areas: string;
  open: string;
  close: string;
  daysMode: DaysMode;
  closedDays: string[];
  prices: PriceRow[];
  services: ServiceRow[];
  ask: boolean;
}

export function formFromFacts(f: BrandFacts): FactsForm {
  return {
    address: f.address,
    areas: f.areas.join(", "),
    open: f.hours?.open ?? "",
    close: f.hours?.close ?? "",
    daysMode: f.closed_days === null ? "unset" : f.closed_days.length === 0 ? "every" : "some",
    closedDays: f.closed_days ?? [],
    prices: f.prices.map((p) => ({ item: p.item, min: String(p.min), max: p.max === null || p.max === p.min ? "" : String(p.max) })),
    services: f.services.map((s) => ({ ...s })),
    ask: f.ask_in_checks,
  };
}

export type FormError = { key: MessageKey; vars?: Vars };

function hasRepeat(names: string[]): string | undefined {
  const seen = new Set<string>();
  return names.find((n) => {
    const k = n.toLowerCase();
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
}

/** The request body, or the first problem to show. Rows left completely blank are dropped. */
export function toFactsInput(v: FactsForm): { body: BrandFactsInput } | { error: FormError } {
  const areas = splitList(v.areas);
  const address = clean(v.address);
  if (address.length > MAX_ADDRESS) return { error: { key: "brandinfo.facts.err.address", vars: { max: MAX_ADDRESS } } };
  if (areas.length > MAX_ROWS || areas.some((a) => a.length > MAX_NAME)) return { error: { key: "brandinfo.facts.err.areas", vars: { max: MAX_ROWS } } };
  if (!v.open !== !v.close) return { error: { key: "brandinfo.facts.err.hours" } };
  if (v.daysMode === "some" && v.closedDays.length === 0) return { error: { key: "brandinfo.facts.err.days" } };

  const prices: BrandFactsInput["prices"] = [];
  for (const row of v.prices) {
    const item = clean(row.item);
    if (!item && !row.min.trim() && !row.max.trim()) continue;
    const min = Number(row.min);
    const max = row.max.trim() ? Number(row.max) : min;
    if (!item || !(min > 0) || !(max >= min)) return { error: { key: "brandinfo.facts.err.price" } };
    prices.push({ item, min, max });
  }
  const services = v.services.map((s) => ({ ...s, name: clean(s.name) })).filter((s) => s.name);
  const repeat = hasRepeat(prices.map((p) => p.item)) ?? hasRepeat(services.map((s) => s.name));
  if (repeat) return { error: { key: "brandinfo.facts.err.repeat", vars: { name: repeat } } };

  return {
    body: {
      address,
      areas,
      hours: v.open ? { open: v.open, close: v.close } : null,
      closed_days: v.daysMode === "unset" ? null : v.daysMode === "every" ? [] : WEEKDAYS.filter((d) => v.closedDays.includes(d)),
      prices,
      services,
      ask_in_checks: v.ask,
    },
  };
}

const FACT_KEY: Record<string, MessageKey> = {
  location: "modules.truth.fact.location",
  hours: "modules.truth.fact.hours",
  closed_days: "modules.truth.fact.closed_days",
};

/** A backend fact key ("price:vada pav") in the reader's language. */
export function factName(fact: string, t: TFunction): string {
  const at = fact.indexOf(":");
  const kind = at < 0 ? fact : fact.slice(0, at);
  const name = at < 0 ? "" : fact.slice(at + 1);
  if (kind === "price") return t("modules.truth.fact.price", { name });
  if (kind === "service") return t("modules.truth.fact.service", { name });
  return FACT_KEY[kind] ? t(FACT_KEY[kind]) : fact;
}

/** What the owner confirmed for one fact, for display next to what AI said. */
export function confirmedValue(fact: string, f: BrandFacts, t: TFunction, fmt: Pick<Formatter, "number">): string {
  const name = fact.slice(fact.indexOf(":") + 1);
  if (fact === "location") {
    const address = f.address.toLowerCase();
    return [f.address, ...f.areas.filter((a) => !address.includes(a.toLowerCase()))].filter(Boolean).join(", ");
  }
  if (fact === "hours" && f.hours) return f.hours.open === f.hours.close ? t("modules.truth.allDay") : `${f.hours.open}–${f.hours.close}`;
  if (fact === "closed_days" && f.closed_days) {
    return f.closed_days.length === 0 ? t("modules.truth.everyDay") : f.closed_days.map((d) => t(`modules.day.${d}` as MessageKey)).join(", ");
  }
  if (fact.startsWith("price:")) {
    const p = f.prices.find((x) => x.item === name);
    if (p) return p.max === null || p.max === p.min ? `₹${fmt.number(p.min)}` : `₹${fmt.number(p.min)}–₹${fmt.number(p.max)}`;
  }
  if (fact.startsWith("service:")) {
    const s = f.services.find((x) => x.name === name);
    if (s) return t(s.offered ? "modules.truth.offered" : "modules.truth.notOffered");
  }
  return "";
}

export type FactState = "wrong" | "right" | "unclear" | "silent";

export function factState(c: FactCheck): FactState {
  if (c.wrong > 0) return "wrong";
  if (c.right > 0) return "right";
  return c.unclear > 0 ? "unclear" : "silent";
}

const ORDER: FactState[] = ["wrong", "unclear", "right", "silent"];

/** Most often wrong first; facts no answer mentions last. */
export function sortChecks(checks: FactCheck[]): FactCheck[] {
  return [...checks].sort(
    (a, b) => ORDER.indexOf(factState(a)) - ORDER.indexOf(factState(b)) || (b.wrong_share ?? 0) - (a.wrong_share ?? 0) || b.wrong - a.wrong,
  );
}
