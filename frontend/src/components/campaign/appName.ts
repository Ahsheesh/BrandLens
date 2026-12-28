// What we call each place a post can go. The server's labels carry setup notes ("Sandbox (simulated…)").
import type { ChannelId } from "../../api/types";
import type { MessageKey } from "../../i18n";
import { CHANNEL_NAME } from "./campaignModel";

const SHORT: Partial<Record<ChannelId, MessageKey>> = {
  facebook_page: "board.campaign.app.facebook",
  x: "board.campaign.app.x",
  google_business: "board.campaign.app.google",
  sandbox: "board.campaign.app.sandbox",
  export: "board.campaign.app.export",
};

export function appName(channel: ChannelId, t: (key: MessageKey) => string): string {
  const key = SHORT[channel];
  return key ? t(key) : CHANNEL_NAME[channel];
}
