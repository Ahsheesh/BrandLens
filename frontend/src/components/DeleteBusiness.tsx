// Deleting a business can't be undone, so this one asks first.
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useState } from "react";
import type { ReactNode } from "react";
import { deleteBrand } from "../api/client";
import { useT } from "../i18n";
import { forgetBrand } from "./hub/brandCache";
import { toast } from "./Toaster";

export function DeleteBusiness({ brandKey, name, trigger, triggerClass, triggerLabel, onDeleted }: { brandKey: string; name: string; trigger: ReactNode; triggerClass: string; triggerLabel?: string; onDeleted: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await deleteBrand(brandKey);
      forgetBrand(brandKey);
      toast(t("brands.delete.done", { name }));
      onDeleted();
    } catch (err) {
      toast(`${t("brands.delete.failed", { name })} ${err instanceof Error ? err.message : ""}`);
      setBusy(false);
    }
  };
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger className={triggerClass} aria-label={triggerLabel} title={triggerLabel}>
        {trigger}
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="scrim" />
        <AlertDialog.Popup className="dialog">
          <AlertDialog.Title render={<h2 />}>{t("brands.delete.ask", { name })}</AlertDialog.Title>
          <AlertDialog.Description className="muted">{t("brands.delete.body")}</AlertDialog.Description>
          <div className="dialog-actions">
            <AlertDialog.Close className="btn btn-secondary">{t("brands.delete.keep")}</AlertDialog.Close>
            <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
              {t("brands.delete.yes")}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
