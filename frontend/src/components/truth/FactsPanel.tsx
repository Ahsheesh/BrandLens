import { useState, type FormEvent } from "react";
import { getFacts, saveFacts } from "../../api/client";
import type { BrandFacts } from "../../api/types";
import { useAsync } from "../../api/useAsync";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useBrandData } from "../../pages/brand/BrandContext";
import { toast } from "../Toaster";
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
      <div className="alert alert-warn" role="status">
        {t("brandinfo.facts.unavailable")}
      </div>
    );
  }
  return <FactsEditor key={brandKey} saved={state.data} />;
}

function FactsEditor({ saved }: { saved: BrandFacts }) {
  const t = useT();
  const { brandKey, reload } = useBrandData();
  const [v, setV] = useState<FactsForm>(() => formFromFacts(saved));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setV(formFromFacts(await saveFacts(brandKey, result.body)));
      reload(); // the next check's question count changes with the facts
      toast(t("brandinfo.facts.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("brandinfo.edit.err.generic"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form facts-form" onSubmit={submit} noValidate>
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
          <label htmlFor="facts-days">{t("brandinfo.facts.days")}</label>
          <select id="facts-days" value={v.daysMode} onChange={(e) => set({ daysMode: e.target.value as DaysMode })}>
            <option value="unset">{t("brandinfo.facts.days.unset")}</option>
            <option value="every">{t("brandinfo.facts.days.every")}</option>
            <option value="some">{t("brandinfo.facts.days.some")}</option>
          </select>
          {v.daysMode === "some" && (
            <div className="facts-days" role="group" aria-label={t("brandinfo.facts.days.some")}>
              {WEEKDAYS.map((d) => (
                <label key={d} className="facts-check">
                  <input
                    type="checkbox"
                    checked={v.closedDays.includes(d)}
                    onChange={(e) => set({ closedDays: e.target.checked ? [...v.closedDays, d] : v.closedDays.filter((x) => x !== d) })}
                  />
                  {t(`modules.day.${d}` as MessageKey)}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <fieldset className="facts-rows">
        <legend>{t("brandinfo.facts.prices")}</legend>
        <p className="field-hint">{t("brandinfo.facts.pricesHint")}</p>
        {v.prices.map((p, i) => (
          <div key={i} className="facts-row">
            <input className="facts-name" value={p.item} aria-label={t("brandinfo.facts.item")} placeholder={t("brandinfo.facts.item")} onChange={(e) => setPrice(i, { item: e.target.value })} />
            <input inputMode="decimal" value={p.min} aria-label={t("brandinfo.facts.from")} placeholder={t("brandinfo.facts.from")} onChange={(e) => setPrice(i, { min: e.target.value })} />
            <input inputMode="decimal" value={p.max} aria-label={t("brandinfo.facts.to")} placeholder={t("brandinfo.facts.to")} onChange={(e) => setPrice(i, { max: e.target.value })} />
            <button type="button" className="btn btn-link" onClick={() => set({ prices: v.prices.filter((_, j) => j !== i) })}>
              {t("brandinfo.facts.remove")}
            </button>
          </div>
        ))}
        {v.prices.length < MAX_ROWS && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => set({ prices: [...v.prices, { item: "", min: "", max: "" }] })}>
            {t("brandinfo.facts.addPrice")}
          </button>
        )}
      </fieldset>

      <fieldset className="facts-rows">
        <legend>{t("brandinfo.facts.services")}</legend>
        <p className="field-hint">{t("brandinfo.facts.servicesHint")}</p>
        {v.services.map((s, i) => (
          <div key={i} className="facts-row">
            <input className="facts-name" value={s.name} aria-label={t("brandinfo.facts.service")} placeholder={t("brandinfo.facts.service")} onChange={(e) => setService(i, { name: e.target.value })} />
            <select value={s.offered ? "yes" : "no"} aria-label={t("brandinfo.facts.offeredLabel")} onChange={(e) => setService(i, { offered: e.target.value === "yes" })}>
              <option value="yes">{t("modules.truth.offered")}</option>
              <option value="no">{t("modules.truth.notOffered")}</option>
            </select>
            <button type="button" className="btn btn-link" onClick={() => set({ services: v.services.filter((_, j) => j !== i) })}>
              {t("brandinfo.facts.remove")}
            </button>
          </div>
        ))}
        {v.services.length < MAX_ROWS && (
          <button type="button" className="btn btn-secondary btn-small" onClick={() => set({ services: [...v.services, { name: "", offered: true }] })}>
            {t("brandinfo.facts.addService")}
          </button>
        )}
      </fieldset>

      <label className="facts-check facts-ask">
        <input type="checkbox" checked={v.ask} onChange={(e) => set({ ask: e.target.checked })} />
        <span>
          {t("brandinfo.facts.ask")}
          <span className="field-hint">{t("brandinfo.facts.askHint")}</span>
        </span>
      </label>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t("common.saving") : t("brandinfo.facts.save")}
        </button>
      </div>
    </form>
  );
}
