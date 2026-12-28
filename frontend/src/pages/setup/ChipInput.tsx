// A list typed one item at a time: Enter or a comma adds, Backspace on an empty box takes the last one
// back, and a pasted list arrives as several.
import { X } from "lucide-react";
import type { ClipboardEvent, KeyboardEvent, Ref } from "react";
import { splitList } from "../../components/brandinfo/listFields";
import { useT } from "../../i18n";
import { joinList } from "./preview";

export function ChipInput({
  id,
  ref,
  value,
  draft,
  onChange,
  placeholder,
  invalid,
  describedBy,
}: {
  id: string;
  ref: Ref<HTMLInputElement>;
  value: string;
  draft: string;
  onChange: (value: string, draft: string) => void;
  placeholder: string;
  invalid?: boolean;
  describedBy: string;
}) {
  const t = useT();
  const items = splitList(value);

  const type = (text: string) => {
    if (!/[,\n]/.test(text)) return onChange(value, text);
    const parts = text.split(/[,\n]/);
    const rest = parts.pop() ?? "";
    onChange(joinList(value, parts.join(",")), rest.trimStart());
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && draft.trim() && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onChange(joinList(value, draft), "");
    } else if (e.key === "Backspace" && !draft && items.length) {
      e.preventDefault();
      onChange(items.slice(0, -1).join(","), "");
    }
  };

  // A one-line box would swallow the line breaks of a pasted list.
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!/[,\n]/.test(text)) return;
    e.preventDefault();
    onChange(joinList(value, `${draft}${text}`), "");
  };

  return (
    <div className={`setup-box is-list${invalid ? " is-invalid" : ""}`}>
      {items.map((item) => (
        <span key={item} className="setup-chip">
          <span>{item}</span>
          <button type="button" aria-label={t("setup.remove", { item })} onClick={() => onChange(items.filter((i) => i !== item).join(","), draft)}>
            <X size={16} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        ref={ref}
        id={id}
        value={draft}
        onChange={(e) => type(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder={items.length ? "" : placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        enterKeyHint="next"
      />
    </div>
  );
}
