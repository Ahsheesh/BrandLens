import { X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Variant, VariantPatch } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { Details } from "../../settings/details";
import { Fold } from "../ui/Fold";
import { appName } from "./appName";
import { charBudget, isAdvisory, normalizeHashtag, parseHashtags } from "./campaignModel";
import { markClaims } from "./claimMarks";
import { IssueList } from "./IssueList";
import { parseIssue, removeHashtag, removePhrase, variantIssues } from "./studioFlow";
import type { SaveState } from "./useDraftSaver";

export function SaveIndicator({ state }: { state: SaveState | undefined }) {
  const t = useT();
  const key: MessageKey | null =
    !state || state === "idle"
      ? null
      : state === "saved"
        ? "board.campaign.save.saved"
        : state === "error"
          ? "board.campaign.save.error"
          : "board.campaign.save.saving";
  return (
    <span className={state === "error" ? "field-error" : "small muted"} role="status">
      {key && t(key)}
    </span>
  );
}

function HashtagInput({ tags, onChange, labelId }: { tags: string[]; onChange: (tags: string[]) => void; labelId: string }) {
  const t = useT();
  const [text, setText] = useState("");
  const shown = tags.map(normalizeHashtag).filter(Boolean);

  const add = (raw: string) => {
    const extra = parseHashtags(raw).filter((x) => !shown.some((s) => s.toLowerCase() === x.toLowerCase()));
    if (extra.length) onChange([...shown, ...extra]);
    setText("");
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || (e.key === " " && text.trim())) {
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && shown.length) {
      onChange(shown.slice(0, -1));
    }
  };

  return (
    <div className="tags">
      {shown.map((tag, i) => (
        <span key={`${tag}-${i}`} className="tag">
          #{tag}
          <button type="button" aria-label={t("board.campaign.editor.removeTag", { tag })} onClick={() => onChange(shown.filter((_, j) => j !== i))}>
            <X size={15} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        aria-labelledby={labelId}
        value={text}
        placeholder={t("board.campaign.editor.tagPlaceholder")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => text.trim() && add(text)}
      />
    </div>
  );
}

export interface VariantEditorProps {
  variant: Variant;
  locked: boolean;
  onChange: (patch: VariantPatch) => void;
  /** The text box, so pressing the words on the wall can land in it. */
  textId?: string;
}

/** One app's words: the text with a live counter, what the claim check says (with one-press fixes),
 * hashtags, link and picture description. */
export function VariantEditor({ variant, locked, onChange, textId }: VariantEditorProps) {
  const t = useT();
  const fmt = useFormat();
  const ownId = useId();
  const boxId = textId ?? ownId;
  const counterId = useId();
  const tagsLabelId = useId();
  const issuesId = useId();
  const budget = charBudget(variant.channel, variant);
  const name = appName(variant.channel, t);
  const issues = variantIssues(variant);
  const hugeLimit = budget.limit >= 100_000;
  const claims = issues.map(parseIssue).flatMap((v) => ((v.kind === "claim" || v.kind === "hashtag_claim") && v.phrase ? [v.phrase] : []));
  const mirror = useRef<HTMLSpanElement>(null);

  return (
    <fieldset className="panel" disabled={locked} aria-label={t("board.campaign.editor.label", { channel: name })}>
      <div className="field">
        <span className="field-top">
          <label htmlFor={boxId}>{t("board.campaign.editor.text")}</label>
          <span id={counterId} className="count num" data-state={budget.state} aria-live="polite">
            {hugeLimit ? t("board.campaign.editor.countOnly", { n: fmt.number(budget.count) }) : t("board.campaign.editor.count", { n: fmt.number(budget.count), limit: fmt.number(budget.limit) })}
          </span>
        </span>
        <span className="claim-field">
          <textarea
            id={boxId}
            onScroll={(e) => mirror.current && (mirror.current.scrollTop = e.currentTarget.scrollTop)}
            rows={variant.channel === "x" ? 5 : 9}
            value={variant.text}
            aria-describedby={`${counterId}${issues.length ? ` ${issuesId}` : ""}`}
            aria-invalid={issues.some((m) => !isAdvisory(m)) || undefined}
            onChange={(e) => onChange({ text: e.target.value })}
          />
          {claims.length > 0 && (
            <span className="claim-mirror" ref={mirror} aria-hidden="true">
              {markClaims(variant.text, claims).map((p, i) => (p.flagged ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
              {"\n "}
            </span>
          )}
        </span>
        <Details>
          <span className="field-hint">
            {t("board.campaign.editor.countHint")}
            {variant.channel === "x" && <> {t("board.campaign.editor.countHintX")}</>}
          </span>
        </Details>
      </div>

      <IssueList
        id={issuesId}
        issues={issues}
        text={variant.text}
        hashtags={variant.hashtags}
        limit={budget.limit}
        disabled={locked}
        onRemovePhrase={(phrase) => onChange({ text: removePhrase(variant.text, phrase) })}
        onRemoveHashtag={(tag) => onChange({ hashtags: removeHashtag(variant.hashtags, tag) })}
      />

      {/* Google posts carry no hashtags; show the box only if some need removing. */}
      {(variant.channel !== "google_business" || variant.hashtags.length > 0) && (
        <div className="field">
          <span id={tagsLabelId} className="field-label">
            {t("board.campaign.editor.hashtags")}
          </span>
          <HashtagInput tags={variant.hashtags ?? []} onChange={(hashtags) => onChange({ hashtags })} labelId={tagsLabelId} />
        </div>
      )}

      <Fold small title={t("board.campaign.editor.more")}>
        <label className="field">
          <span className="field-label">{t("board.campaign.editor.link")}</span>
          <input type="url" inputMode="url" placeholder="https://" value={variant.link ?? ""} onChange={(e) => onChange({ link: e.target.value || null })} />
        </label>
        <label className="field">
          <span className="field-label">{t("board.campaign.editor.alt")}</span>
          <input value={variant.alt_text ?? ""} placeholder={t("board.campaign.editor.altPlaceholder")} onChange={(e) => onChange({ alt_text: e.target.value || null })} />
        </label>
      </Fold>
    </fieldset>
  );
}
