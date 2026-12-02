export const STARTING_CHIPS = 1_000;
export const SEATS_PER_TABLE = 5;
export const BETTING_WINDOW_MS = 30_000;
export const WAGER_PRESETS = [2, 10, 50, 100, 250] as const;
export const TURN_WINDOW_MS = 30_000;
export const OPENING_CARD_INTERVAL_MS = 450;
export const DEALER_CARD_INTERVAL_MS = 900;
export const DEALER_REVEAL_BUFFER_MS = 1000;
export const RESULT_DISPLAY_MS = 2000;

export function dealerRevealEnd(startTime: number, cardCount: number) {
  return startTime + Math.max(1, cardCount) * DEALER_CARD_INTERVAL_MS + RESULT_DISPLAY_MS;
}
export const SEAT_HEARTBEAT_MS = 10_000;
export const SEAT_LEASE_MS = 45_000;
export const AVATAR_BUCKET = "avatars";

export function avatarPath(playerId: string) {
  return `${playerId}/avatar`;
}

export function tableTopic(tableId: string) {
  return `blackjack:${tableId}`;
}
