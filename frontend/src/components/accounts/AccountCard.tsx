import { Menu } from "@base-ui/react/menu";
import { Check, Ellipsis, TriangleAlert } from "lucide-react";
import type { AccountStatus } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { Details } from "../../settings/details";
import { ChannelIcon } from "./ChannelIcon";
import { SETUP_DOC_PATH, accountView, platformKey, setupDocUrl } from "./accountsModel";

export interface CardNote {
  tone: "ok" | "err";
  text: string;
}

export type CardAction = "connect" | "manual" | "test" | "disconnect";

/** One platform in Details → Where your posts go: its state, one line, and at most one button. */
export function AccountCard({
  status,
  busy,
  note,
  onAction,
  onDismissNote,
}: {
  status: AccountStatus;
  busy: string | null;
  note: CardNote | null;
  onAction: (action: CardAction) => void;
  onDismissNote: () => void;
}) {
  const t = useT();
  const fmt = useFormat();
  const view = accountView(status);
  const platform = t(platformKey(status.channel));
  const name = status.account_name || platform;
  const headingId = `acc-card-${status.channel}`;
  const disabled = busy !== null;

  const connected = status.state === "connected";
  // The one button in view; everything else is behind "more".
  const main = view.primary && (!connected || view.expiry === "soon" || status.method === "env") ? "connect" : !connected && view.manual ? "manual" : null;
  const more: [CardAction, string][] = [];
  if (view.test) more.push(["test", t("brandinfo.accounts.action.test")]);
  if (view.primary && main !== "connect") more.push(["connect", t(view.primary === "connect" ? "brandinfo.accounts.action.connect" : "brandinfo.accounts.action.reconnect")]);
  if (view.manual && main !== "manual") more.push(["manual", t(view.manual === "enter" ? "brandinfo.accounts.action.manual" : "brandinfo.accounts.action.update")]);
  if (view.disconnect) more.push(["disconnect", t("brandinfo.accounts.action.disconnect")]);
  const mainLabel =
    main === "connect"
      ? t(view.primary === "reconnect" ? "brandinfo.accounts.action.reconnectAria" : "brandinfo.accounts.action.connectAria", { platform })
      : t(view.manual === "update" ? "brandinfo.accounts.action.updateAria" : "brandinfo.accounts.action.manualAria", { platform });

  return (
    <li className={`acc-row is-${view.tone}`} aria-busy={disabled || undefined}>
      <span className="acc-icon">
        <ChannelIcon channel={status.channel} />
      </span>
      <div className="acc-text">
        <h3 id={headingId} className="acc-name" tabIndex={-1}>
          {platform}
        </h3>
        <p className="acc-state">
          {view.tone === "ok" && <Check size={14} aria-hidden="true" />}
          {(view.tone === "err" || (view.tone === "warn" && connected)) && <TriangleAlert size={14} aria-hidden="true" />}
          {t(view.pill)}
        </p>
        <p className="acc-line">{t(view.line, { name, platform })}</p>
        {view.expiry !== "none" && status.expires_at && (
          <p className={`acc-line${view.expiry === "soon" ? " is-warn" : ""}`}>
            {t(view.expiry === "soon" ? "brandinfo.accounts.expiresSoon" : "brandinfo.accounts.expiresOn", { date: fmt.date(status.expires_at) })}
          </p>
        )}
      </div>
      <div className="acc-actions">
        {main && (
          <button type="button" className={`btn btn-small ${main === "connect" ? "btn-secondary" : "btn-ghost"}`} onClick={() => onAction(main)} disabled={disabled} aria-label={mainLabel}>
            {main === "connect"
              ? t(view.primary === "reconnect" ? "brandinfo.accounts.action.reconnect" : "brandinfo.accounts.action.connect")
              : t(view.manual === "update" ? "brandinfo.accounts.action.update" : "brandinfo.accounts.action.manual")}
          </button>
        )}
        {more.length > 0 && (
          <Menu.Root>
            <Menu.Trigger className="icon-btn acc-more" aria-label={t("brandinfo.accounts.more", { platform })} disabled={disabled}>
              <Ellipsis size={18} aria-hidden="true" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="menu-positioner" sideOffset={8} align="end">
                <Menu.Popup className="menu">
                  {more.map(([action, label]) => (
                    <Menu.Item key={action} className={`menu-item${action === "disconnect" ? " acc-danger" : ""}`} onClick={() => onAction(action)}>
                      {label}
                    </Menu.Item>
                  ))}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </div>
      <div className="acc-extra">
        <Details>
        {status.state === "connected" && (status.method === "oauth" || status.method === "manual") && (
          <p className="acc-line">{t(status.method === "oauth" ? "brandinfo.accounts.via.oauth" : "brandinfo.accounts.via.manual", { platform })}</p>
        )}
        {view.showDetail && status.detail && (
          <div className="acc-tech">
            <strong>{t("brandinfo.accounts.techDetail")}</strong>
            <p lang="en">{status.detail}</p>
          </div>
        )}
        {view.docs && (
          <p className="acc-line">
            {t("brandinfo.accounts.docs")}{" "}
            <a href={setupDocUrl(status.channel)} target="_blank" rel="noreferrer">
              {SETUP_DOC_PATH}
            </a>
          </p>
        )}
      </Details>
        {note && (
          <div className={`acc-note acc-note-${note.tone}`} role={note.tone === "err" ? "alert" : "status"}>
            <span>{note.text}</span>
            <button type="button" className="btn btn-ghost btn-small" onClick={onDismissNote}>
              {t("brandinfo.accounts.dismiss")}
            </button>
          </div>
        )}
        {busy && (
          <p className="acc-line" role="status">
            {busy}
          </p>
        )}
      </div>
    </li>
  );
}
