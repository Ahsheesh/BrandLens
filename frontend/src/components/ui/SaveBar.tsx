// Slides up when something on the page has changed and hasn't been saved yet, and stays in view until it is.
import { useT } from "../../i18n";

export function SaveBar({ open, busy, save, note, form, onSave, onUndo }: { open: boolean; busy: boolean; save: string; note?: string; /** The form it submits; without one, `onSave` is called. */ form?: string; onSave?: () => void; onUndo: () => void }) {
  const t = useT();
  return (
    <div className="save-bar" data-open={open || undefined} inert={!open}>
      <p>{note ?? t("pages.q.unsaved")}</p>
      <button type="button" className="btn btn-ghost btn-small" onClick={onUndo} disabled={busy}>
        {t("pages.q.undo")}
      </button>
      <button type={form ? "submit" : "button"} form={form} className="btn btn-small" onClick={onSave} disabled={busy}>
        {busy ? t("common.saving") : save}
      </button>
    </div>
  );
}
