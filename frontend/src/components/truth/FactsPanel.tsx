import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { getFacts, saveFacts } from "../../api/client";
import type { BrandFacts } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { toast } from "../Toaster";
import { SaveBar } from "../ui/SaveBar";
import { MAX_ROWS, WEEKDAYS, formFromFacts, toFactsInput, type DaysMode, type FactsForm } from "./factsModel";

/** Facts the owner confirms (address, hours, prices, services). Truth Check compares AI answers with
 * these and nothing else; anything left blank is never checked. */
export function FactsPanel() {
  const t = useT();
  const { brandKey } = useBrandData();
  const state = useAsync(() => getFacts(brandKey), [brandKey]);
  if (state.status === "loading") return <p className="status">{t("common.loading")}</p>;
  if (state.status === "error") {
    return (
      <p className="alert alert-warn" role="status">
        {t("brandinfo.facts.unavailable")}
      </p>
    );
  }
  return <FactsEditor key={brandKey} saved={state.data} />;
}

function FactsEditor({ saved }: { saved: BrandFacts }) {
  const t = useT();
  const { brandKey, reload } = useBrandData();
  const [v, setV] = useState<FactsForm>(() => formFromFacts(saved));
  const [stored, setStored] = useState(v);
  const dirty = JSON.stringify(v) !== JSON.stringify(stored);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const set = (patch: Partial<FactsForm>) => {
    setV((prev) => ({ ...prev, ...patch }));
    setError(null);
  };
  const setPrice = (i: number, patch: Partial<FactsForm["prices"][number]>) =>
    set({ prices: v.prices.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const setService = (i: number, patch: Partial<FactsForm["services"][number]>) =>
    set({ services: v.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = toFactsInput(v);
    if ("error" in result) {
      setError(t(result.error.key, result.error.vars));
      return;
    }
    setBusy(true);
    try {
      const next = formFromFacts(await saveFacts(brandKey, result.body));
      setV(next);
      setStored(next);
      reload(); // the next check's question count changes with the facts
      toast(t("brandinfo.facts.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("brandinfo.edit.err.generic"));
    } finally {
      setBusy(false);
    }
  }

  const MODES: { id: DaysMode; label: MessageKey }[] = [
    { id: "unset", label: "brandinfo.facts.days.unset" },
    { id: "every", label: "brandinfo.facts.days.every" },
    { id: "some", label: "brandinfo.facts.days.some" },
  ];

  return (
    <form id={formId} className="form" onSubmit={submit} noValidate>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="facts-address">{t("brandinfo.facts.address")}</label>
          <input id="facts-address" value={v.address} onChange={(e) => set({ address: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="facts-areas">{t("brandinfo.facts.areas")}</label>
          <input id="facts-areas" value={v.areas} onChange={(e) => set({ areas: e.target.value })} aria-describedby="facts-areas-hint" />
          <span id="facts-areas-hint" className="field-hint">
            {t("brandinfo.facts.areasHint")}
          </span>
        </div>
        <div className="field">
          <label htmlFor="facts-open">{t("brandinfo.facts.open")}</label>
          <input id="facts-open" type="time" value={v.open} onChange={(e) => set({ open: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="facts-close">{t("brandinfo.facts.close")}</label>
          <input id="facts-close" type="time" value={v.close} onChange={(e) => set({ close: e.target.value })} aria-describedby="facts-close-hint" />
          <span id="facts-close-hint" className="field-hint">
            {t("brandinfo.facts.closeHint")}
          </span>
        </div>
        <div className="field form-wide">
          <span className="field-label" id="facts-days">
            {t("brandinfo.facts.days")}
          </span>
          <div className="pick" role="group" aria-labelledby="facts-days">
            {MODES.map((m) => (
              <button key={m.id} type="button" aria-pressed={v.daysMode === m.id} onClick={() => set({ daysMode: m.id })}>
                {t(m.label)}
              </button>
            ))}
          </div>
          {v.daysMode === "some" && (
            <div className="days-closed" role="group" aria-label={t("brandinfo.facts.days.some")}>
              {WEEKDAYS.map((d) => {
                const closed = v.closedDays.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={closed} onClick={() => set({ closedDays: closed ? v.closedDays.filter((x) => x !== d) : [...v.closedDays, d] })}>
                    {t(`modules.day.${d}` as MessageKey)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <fieldset className="price-list">
        <legend>{t("brandinfo.facts.prices")}</legend>
        <p className="field-hint">{t("brandinfo.facts.pricesHint")}</p>
        {v.prices.map((p, i) => (
          <div key={i} className="price-row">
            <input value={p.item} aria-label={t("brandinfo.facts.item")} placeholder={t("brandinfo.facts.item")} onChange={(e) => setPrice(i, { item: e.target.value })} />
            <input inputMode="decimal" value={p.min} aria-label={t("brandinfo.facts.from")} placeholder={t("brandinfo.facts.from")} onChange={(e) => setPrice(i, { min: e.target.value })} />
            <input inputMode="decimal" value={p.max} aria-label={t("brandinfo.facts.to")} placeholder={t("brandinfo.facts.to")} onChange={(e) => setPrice(i, { max: e.target.value })} />
            <button type="button" className="icon-btn" aria-label={t("brandinfo.facts.removeItem", { item: p.item || t("brandinfo.facts.item") })} onClick={() => set({ prices: v.prices.filter((_, j) => j !== i) })}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
        {v.prices.length < MAX_ROWS && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => set({ prices: [...v.prices, { item: "", min: "", max: "" }] })}>
            <Plus size={16} aria-hidden="true" />
            {t("brandinfo.facts.addPrice")}
          </button>
        )}
      </fieldset>

      <fieldset className="price-list">
        <legend>{t("brandinfo.facts.services")}</legend>
        <p className="field-hint">{t("brandinfo.facts.servicesHint")}</p>
        {v.services.map((s, i) => (
          <div key={i} className="price-row is-service">
            <input value={s.name} aria-label={t("brandinfo.facts.service")} placeholder={t("brandinfo.facts.service")} onChange={(e) => setService(i, { name: e.target.value })} />
            <select value={s.offered ? "yes" : "no"} aria-label={t("brandinfo.facts.offeredLabel")} onChange={(e) => setService(i, { offered: e.target.value === "yes" })}>
              <option value="yes">{t("modules.truth.offered")}</option>
              <option value="no">{t("modules.truth.notOffered")}</option>
            </select>
            <button type="button" className="icon-btn" aria-label={t("brandinfo.facts.removeItem", { item: s.name || t("brandinfo.facts.services") })} onClick={() => set({ services: v.services.filter((_, j) => j !== i) })}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
        {v.services.length < MAX_ROWS && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => set({ services: [...v.services, { name: "", offered: true }] })}>
            <Plus size={16} aria-hidden="true" />
            {t("brandinfo.facts.addService")}
          </button>
        )}
      </fieldset>

      <div className="switch-row card">
        <div>
          <b id="facts-ask">{t("brandinfo.facts.ask")}</b>
          <p id="facts-ask-hint">{t("brandinfo.facts.askHint")}</p>
        </div>
        <button type="button" role="switch" className="switch" aria-checked={v.ask} aria-labelledby="facts-ask" aria-describedby="facts-ask-hint" onClick={() => set({ ask: !v.ask })} />
      </div>

      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}
      <SaveBar open={dirty} busy={busy} save={t("brandinfo.facts.save")} form={formId} onUndo={() => set(stored)} />
    </form>
  );
}
