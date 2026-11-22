export const STARTING_CHIPS = 1_000;
export const SEATS_PER_TABLE = 5;
export const BETTING_WINDOW_MS = 30_000;
export const TURN_WINDOW_MS = 30_000;
export const SEAT_HEARTBEAT_MS = 10_000;
export const SEAT_LEASE_MS = 45_000;
export const AVATAR_BUCKET = "avatars";

export function avatarPath(playerId: string) {
  return `${playerId}/avatar`;
}

export function tableTopic(tableId: string) {
  return `blackjack:${tableId}`;
}
