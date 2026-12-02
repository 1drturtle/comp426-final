import { sql } from "drizzle-orm";
import {
  bigint, check, index, integer, jsonb, pgEnum, pgPolicy, pgSchema, pgTable, primaryKey, text, timestamp,
  unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { SEAT_LEASE_MS, SEATS_PER_TABLE, STARTING_CHIPS } from "../../lib/blackjack/constants";
import type { Card } from "../blackjack/rules";

// Supabase owns auth.users; only its primary key is referenced by this schema.
const authUsers = pgSchema("auth").table("users", { id: uuid("id").primaryKey() });
const instant = (name: string) => timestamp(name, { withTimezone: true });

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
  username: text("username"),
  email: text("email"),
  chipBalance: bigint("chip_balance", { mode: "number" }).notNull().default(STARTING_CHIPS),
  avatarPath: text("avatar_path"),
}, (table) => [
  check("profiles_nonnegative_balance", sql`${table.chipBalance} >= 0`),
  pgPolicy("Users can read their own profile", {
    for: "select",
    to: "authenticated",
    using: sql`(select auth.uid()) = ${table.id}`,
  }),
]).enableRLS();

export const blackjackTables = pgTable("blackjack_tables", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  ownerId: uuid("owner_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: instant("created_at").notNull().defaultNow(),
  closedAt: instant("closed_at"),
}, (table) => [
  check("blackjack_tables_name_length", sql`char_length(${table.name}) between 1 and 60`),
  index("blackjack_tables_owner_idx").on(table.ownerId),
  index("blackjack_tables_lobby_idx").on(table.createdAt, table.id).where(sql`${table.closedAt} is null`),
]).enableRLS();

export const tableSeats = pgTable("table_seats", {
  playerId: uuid("player_id").primaryKey().references(() => profiles.id, { onDelete: "cascade" }),
  tableId: uuid("table_id").notNull().references(() => blackjackTables.id),
  seatNumber: integer("seat_number").notNull(),
  joinedAt: instant("joined_at").notNull().defaultNow(),
  leaseExpiresAt: instant("lease_expires_at").notNull()
    .default(sql`now() + interval '${sql.raw(String(SEAT_LEASE_MS))} milliseconds'`),
}, (table) => [
  unique("table_seats_table_seat_unique").on(table.tableId, table.seatNumber),
  index("table_seats_lease_idx").on(table.leaseExpiresAt),
  check("table_seats_number_range", sql`${table.seatNumber} between 1 and ${sql.raw(String(SEATS_PER_TABLE))}`),
]).enableRLS();

export const roundPhase = pgEnum("blackjack_round_phase", ["betting", "playing", "settled", "canceled"]);
export const handStatus = pgEnum("blackjack_hand_status", ["waiting", "playing", "stood", "bust", "blackjack"]);
export const handOutcome = pgEnum("blackjack_hand_outcome", ["win", "loss", "push"]);

export const rounds = pgTable("rounds", {
  id: uuid("id").defaultRandom().primaryKey(),
  tableId: uuid("table_id").notNull().references(() => blackjackTables.id),
  phase: roundPhase("phase").notNull().default("betting"),
  createdAt: instant("created_at").notNull().defaultNow(),
  finishedAt: instant("finished_at"),
  deadlineAt: instant("deadline_at"),
  currentSeat: integer("current_seat"),
  revision: integer("revision").notNull().default(0),
  deck: jsonb("deck").$type<Card[]>().notNull().default([]),
  dealerCards: jsonb("dealer_cards").$type<Card[]>().notNull().default([]),
}, (table) => [
  uniqueIndex("rounds_one_active_per_table").on(table.tableId)
    .where(sql`${table.phase} in ('betting', 'playing')`),
  index("rounds_table_history_idx").on(table.tableId, table.createdAt, table.id),
]).enableRLS();

export const roundHands = pgTable("round_hands", {
  id: uuid("id").defaultRandom().primaryKey(),
  roundId: uuid("round_id").notNull().references(() => rounds.id),
  playerId: uuid("player_id").references(() => profiles.id, { onDelete: "set null" }),
  seatNumber: integer("seat_number").notNull(),
  cards: jsonb("cards").$type<Card[]>().notNull().default([]),
  wager: integer("wager").notNull(),
  status: handStatus("status").notNull().default("waiting"),
  outcome: handOutcome("outcome"),
  chipsReturned: integer("chips_returned"),
}, (table) => [
  unique("round_hands_round_player_unique").on(table.roundId, table.playerId),
  unique("round_hands_round_seat_unique").on(table.roundId, table.seatNumber),
  index("round_hands_player_idx").on(table.playerId),
  check("round_hands_even_wager", sql`${table.wager} > 0 and ${table.wager} % 2 = 0`),
  check("round_hands_settlement", sql`
    (${table.outcome} is null and ${table.chipsReturned} is null)
    or (${table.outcome} is not null and ${table.chipsReturned} is not null and ${table.chipsReturned} >= 0)
  `),
]).enableRLS();

export const roundPasses = pgTable("round_passes", {
  roundId: uuid("round_id").notNull().references(() => rounds.id, { onDelete: "cascade" }),
  playerId: uuid("player_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
}, (table) => [
  primaryKey({ columns: [table.roundId, table.playerId] }),
  index("round_passes_player_idx").on(table.playerId),
]).enableRLS();

export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  tableId: uuid("table_id").notNull().references(() => blackjackTables.id),
  senderId: uuid("sender_id").references(() => profiles.id, { onDelete: "set null" }),
  message: text("message").notNull(),
  sentAt: instant("sent_at").notNull().defaultNow(),
}, (table) => [
  index("chat_messages_table_history_idx").on(table.tableId, table.sentAt, table.id),
  index("chat_messages_sender_idx").on(table.senderId),
  check("chat_messages_length", sql`char_length(${table.message}) between 1 and 500`),
]).enableRLS();
