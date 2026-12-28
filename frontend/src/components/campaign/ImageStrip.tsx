import { RefreshCw } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { mediaUrl } from "../../api/client";
import { IMAGE_SIZES } from "../../api/types";
import type { Asset, ImageFormat, RegenerateImageRequest } from "../../api/types";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useDetails } from "../../settings/details";
import { Fold } from "../ui/Fold";
import { FORMAT_LABEL, latestAssetByFormat } from "./campaignModel";

/** Looks: the value sent as `style` to regenerate-image. */
const STYLES: { id: string; key: MessageKey }[] = [
  { id: "warm", key: "board.campaign.image.style.warm" },
  { id: "minimal", key: "board.campaign.image.style.minimal" },
  { id: "festive", key: "board.campaign.image.style.festive" },
  { id: "photo", key: "board.campaign.image.style.photo" },
];

/** The server's limit for words drawn on a picture. */
const WORDS_MAX = 48;

export interface ImageStripProps {
  assets: Asset[];
  /** The picture this post carries. */
  active: Asset | null;
  channelName: string;
  /** Shapes this app posts, most natural first. */
  formats: ImageFormat[];
  busy: boolean;
  disabled: boolean;
  /** Why the last try failed, in words. */
  error: string | null;
  onRegenerate: (req: RegenerateImageRequest) => void;
  onUse: (assetId: string) => void;
}

/**
 * The picture: pick its shape, draw another with one press, or change the words on it. The words are
 * drawn by our compositor, never by the image model, and go through the claim check.
 */
export function ImageStrip({ assets, active, channelName, formats, busy, disabled, error, onRegenerate, onUse }: ImageStripProps) {
  const t = useT();
  const { showDetails } = useDetails();
  const [words, setWords] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState<string | null>(null);
  const headingId = useId();
  const wordsId = useId();

  const sorted = [...assets].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  const byFormat = latestAssetByFormat(assets);
  const shape = active?.format ?? formats[0] ?? "square";
  const shownWords = words ?? active?.overlay_text ?? "";

  const draw = (format: ImageFormat) => {
    const req: RegenerateImageRequest = { format, seed: Math.floor(Math.random() * 1_000_000) };
    if (prompt.trim()) req.prompt = prompt.trim();
    if (style) req.style = style;
    // Unchanged words are left to the server, which keeps them.
    if (words !== null && words.trim()) req.overlay_text = words.trim();
    onRegenerate(req);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    draw(shape);
  };

  return (
    <section className="panel" aria-labelledby={headingId}>
      <div className="panel-head">
        <h2 id={headingId}>{t("board.campaign.image.title")}</h2>
        <button type="button" className="btn btn-secondary" disabled={disabled || busy} onClick={() => draw(shape)}>
          <RefreshCw size={18} aria-hidden="true" />
          {busy ? t("board.campaign.image.working") : t("board.campaign.image.regenerate")}
        </button>
      </div>

      {sorted.length > 1 && (
        <ul className="thumbs">
          {sorted.map((a) => {
            const label = `${t(FORMAT_LABEL[a.format])}${a.overlay_text ? `: ${a.overlay_text}` : ""}${showDetails ? ` (${a.provider}, ${IMAGE_SIZES[a.format].join("×")})` : ""}`;
            return (
              <li key={a.asset_id}>
                <button type="button" aria-pressed={a.asset_id === active?.asset_id} aria-label={t("board.campaign.image.usePicture", { picture: label, channel: channelName })} title={label} disabled={disabled} onClick={() => onUse(a.asset_id)}>
                  <img src={mediaUrl(a.path, a.created_at)} alt="" loading="lazy" decoding="async" width={IMAGE_SIZES[a.format][0]} height={IMAGE_SIZES[a.format][1]} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {formats.length > 1 && (
        <div className="pick" role="group" aria-label={t("board.campaign.image.format")}>
          {formats.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={shape === f}
              disabled={disabled || busy}
              onClick={() => {
                const have = byFormat.get(f);
                if (have) onUse(have.asset_id);
                else draw(f);
              }}
            >
              {t(FORMAT_LABEL[f])}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="field">
        <span className="field-top">
          <label htmlFor={wordsId}>{t("board.campaign.image.words")}</label>
          <span className="count num">{t("board.campaign.editor.count", { n: shownWords.length, limit: WORDS_MAX })}</span>
        </span>
        <span className="name-form is-flat">
          <input id={wordsId} maxLength={WORDS_MAX} value={shownWords} disabled={disabled} aria-invalid={error ? true : undefined} onChange={(e) => setWords(e.target.value)} />
          <button type="submit" className="btn btn-secondary" disabled={disabled || busy || words === null || !words.trim()}>
            {t("board.campaign.image.putWords")}
          </button>
        </span>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </form>

      <Fold small title={t("board.campaign.image.look")}>
        <label className="field">
          <span className="field-label">{t("board.campaign.image.prompt")}</span>
          <input value={prompt} disabled={disabled} placeholder={t("board.campaign.image.promptPlaceholder")} onChange={(e) => setPrompt(e.target.value)} />
        </label>
        <div className="panel">
          <div className="pick" role="group" aria-label={t("board.campaign.image.style")}>
            {STYLES.map((s) => (
              <button key={s.id} type="button" aria-pressed={style === s.id} disabled={disabled} onClick={() => setStyle((cur) => (cur === s.id ? null : s.id))}>
                {t(s.key)}
              </button>
            ))}
          </div>
          <p className="small">{t("board.campaign.image.note")}</p>
        </div>
      </Fold>
    </section>
  );
}
