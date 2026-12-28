// What is about to be sent, in a loose pile on the wall. Each one flies off as it goes.
import type { CSSProperties } from "react";
import { mediaUrl } from "../../api/client";
import type { Asset, ChannelId } from "../../api/types";
import { useFormat, useT } from "../../i18n";
import { PlantLabel } from "../../shell/Split";
import { ChannelIcon } from "../accounts/ChannelIcon";
import { appName } from "./appName";
import { assetForVariant, composePost } from "./campaignModel";
import type { SendState } from "./PublishStep";
import type { Sendable } from "./studioFlow";

/** Where each lies: across and down from the middle (shares of its own width), and turned by so many degrees. */
const LIE = [
  [-0.34, -0.42, -7],
  [0.4, -0.3, 5],
  [-0.12, 0.12, 3],
  [0.52, 0.36, -5],
  [-0.56, 0.4, 6],
  [0.12, -0.62, -3],
  [-0.62, -0.06, -4],
  [0.2, 0.62, 8],
];

export function PostPile({ sends, assets, progress }: { sends: Sendable[]; assets: Asset[]; progress: Partial<Record<ChannelId, SendState>> }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <>
      <ul className="pile" aria-hidden="true">
        {sends.map((d, i) => {
          const asset = assetForVariant(assets, d.variant);
          const [x, y, turn] = sends.length === 1 ? [0, 0, -3] : LIE[i % LIE.length];
          return (
            <li key={d.channel} data-state={progress[d.channel]} style={{ "--x": x, "--y": y, "--turn": `${turn}deg`, "--i": i } as CSSProperties}>
              {asset ? <img src={mediaUrl(asset.path, asset.created_at)} alt="" /> : <span className="pile-words">{composePost(d.variant)}</span>}
              <b>
                <ChannelIcon channel={d.channel} size={17} />
                {appName(d.channel, t)}
              </b>
            </li>
          );
        })}
      </ul>
      {sends.length > 0 && (
        <PlantLabel>
          <p className="label-score">
            <b>{fmt.number(sends.length)}</b>
            <span>
              <span>{t.n("board.campaign.wall.places", sends.length)}</span>
              <span>{t("board.campaign.wall.leaves")}</span>
            </span>
          </p>
        </PlantLabel>
      )}
    </>
  );
}
