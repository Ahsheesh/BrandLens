// Why something wasn't sent, in our words.
import type { MessageKey } from "../../i18n";
import type { BlockReason } from "./studioFlow";

export const BLOCK_LINE: Record<BlockReason, MessageKey> = {
  token_unset: "board.campaign.result.block.token_unset",
  token_missing: "board.campaign.result.block.token_missing",
  not_approved: "board.campaign.result.block.not_approved",
  not_connected: "board.campaign.result.block.not_connected",
  switched_off: "board.campaign.result.block.switched_off",
  other: "board.campaign.result.block.other",
};
