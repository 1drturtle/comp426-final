import "server-only";

import { TRPCError } from "@trpc/server";
import { and, asc, count, eq, inArray, isNull, sql, type SQLWrapper } from "drizzle-orm";
import { SEAT_LEASE_MS, SEATS_PER_TABLE } from "@/lib/blackjack/constants";
import { getDb, type DbTransaction } from "@/server/db";
import { blackjackTables, profiles, roundHands, rounds, tableSeats } from "@/server/db/schema";

export async function lockOpenTable(tx: DbTransaction, tableId: string, lock: "update" | "share" = "update") {
  // Lock the table so its open status stays valid during the operation.
  const [table] = await tx.select({
    ownerId: blackjackTables.ownerId,
    closedAt: blackjackTables.closedAt,
  }).from(blackjackTables).where(eq(blackjackTables.id, tableId)).for(lock);
  if (!table || table.closedAt) throw new TRPCError({ code: "NOT_FOUND", message: "This table is closed or unavailable." });
  return table;
}

export function seatFilter(tableId: string, playerId: string) {
  return and(eq(tableSeats.tableId, tableId), eq(tableSeats.playerId, playerId));
}

export function assertSeat(seat: unknown): asserts seat {
  if (!seat) throw new TRPCError({ code: "FORBIDDEN", message: "Join this table first." });
}

export async function requireSeat(tx: DbTransaction, tableId: string, playerId: string) {
  // Find the caller's seat to enforce table membership.
  const seat = await tx.query.tableSeats.findFirst({
    where: seatFilter(tableId, playerId),
    columns: { seatNumber: true },
  });
  assertSeat(seat);
  return seat;
}

export function activeRound(tableId: string | SQLWrapper) {
  return and(eq(rounds.tableId, tableId), inArray(rounds.phase, ["betting", "playing"]));
}

export async function renewSeat(tx: DbTransaction, tableId: string, playerId: string) {
  const [seat] = await tx.update(tableSeats)
    .set({ leaseExpiresAt: sql`clock_timestamp() + ${SEAT_LEASE_MS} * interval '1 millisecond'` })
    .where(seatFilter(tableId, playerId)).returning();
  assertSeat(seat);
  return seat;
}

export function heartbeat(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId, "share");
    await renewSeat(tx, tableId, playerId);
  });
}

export async function notifyTable(tableId: string) {
  try {
    // Notify table subscribers after the mutation commits.
    await getDb().execute(sql`select private.notify_blackjack_table(${tableId}::uuid)`);
  } catch (error) {
    // The mutation has committed. Clients can recover through their periodic refetch.
    console.warn("Could not broadcast a blackjack table update.", error);
  }
}

export async function listTables(playerId: string) {
  const db = getDb();
  // List open tables with owner names and seat counts.
  const tables = await db.select({
    id: blackjackTables.id,
    name: blackjackTables.name,
    ownerName: profiles.username,
    seatsTaken: count(tableSeats.playerId),
  }).from(blackjackTables)
    .leftJoin(tableSeats, eq(tableSeats.tableId, blackjackTables.id))
    .leftJoin(profiles, eq(profiles.id, blackjackTables.ownerId))
    .where(isNull(blackjackTables.closedAt))
    .groupBy(blackjackTables.id, profiles.username)
    .orderBy(asc(blackjackTables.createdAt), asc(blackjackTables.id));
  // Identify which table the caller can return to from the lobby.
  const seat = await db.query.tableSeats.findFirst({
    where: eq(tableSeats.playerId, playerId),
    columns: { tableId: true },
  });
  return { tables, seatedTableId: seat?.tableId ?? null };
}

async function insertSeat(tx: DbTransaction, tableId: string, playerId: string, seatNumber: number) {
  // Claim a seat while enforcing one seat per player.
  const [seat] = await tx.insert(tableSeats).values({ tableId, playerId, seatNumber })
    .onConflictDoNothing({ target: tableSeats.playerId }).returning();
  if (!seat) throw new TRPCError({ code: "CONFLICT", message: "You already have a seat at another table." });
  return seat;
}

export async function createTable(playerId: string, name: string) {
  return getDb().transaction(async (tx) => {
    // Create the table before seating its owner in the same transaction.
    const [table] = await tx.insert(blackjackTables).values({ name, ownerId: playerId })
      .returning({ id: blackjackTables.id });
    await insertSeat(tx, table.id, playerId, 1);
    return table;
  });
}

export async function joinTable(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    // Find occupied seats before assigning an available one.
    const seats = await tx.query.tableSeats.findMany({ where: eq(tableSeats.tableId, tableId) });
    if (seats.some((seat) => seat.playerId === playerId)) return renewSeat(tx, tableId, playerId);

    // Account deletion can release a seat while its hand still occupies that round's position.
    const hands = await tx.select({ seatNumber: roundHands.seatNumber }).from(roundHands)
      .innerJoin(rounds, eq(roundHands.roundId, rounds.id)).where(activeRound(tableId));
    const occupied = new Set(seats.map((seat) => seat.seatNumber));
    for (const hand of hands) occupied.add(hand.seatNumber);
    const nextSeat = Array.from({ length: SEATS_PER_TABLE }, (_, index) => index + 1)
      .find((seatNumber) => !occupied.has(seatNumber));
    if (nextSeat === undefined) throw new TRPCError({ code: "CONFLICT", message: "This table is full." });
    return insertSeat(tx, tableId, playerId, nextSeat);
  });
}

export async function leaveTable(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    await requireSeat(tx, tableId, playerId);
    // Check for an unresolved wager before letting the player leave.
    const [openHand] = await tx.select({ id: roundHands.id }).from(roundHands)
      .innerJoin(rounds, eq(roundHands.roundId, rounds.id))
      .where(and(activeRound(tableId), eq(roundHands.playerId, playerId))).limit(1);
    if (openHand) throw new TRPCError({ code: "CONFLICT", message: "Wait for your wager to settle before leaving." });
    // Release this player's seat for someone else.
    await tx.delete(tableSeats).where(seatFilter(tableId, playerId));
  });
}

export async function closeTable(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    const table = await lockOpenTable(tx, tableId);
    if (table.ownerId !== playerId) throw new TRPCError({ code: "FORBIDDEN", message: "Only the owner can close this table." });
    // Check that the table has no active round before closing it.
    const active = await tx.query.rounds.findFirst({ where: activeRound(tableId), columns: { id: true } });
    if (active) throw new TRPCError({ code: "CONFLICT", message: "Wait for the round to finish before closing." });
    // Remove the table from the lobby while preserving its history.
    await tx.update(blackjackTables).set({ closedAt: new Date() }).where(eq(blackjackTables.id, tableId));
    // Release all seats so players can join other tables.
    await tx.delete(tableSeats).where(eq(tableSeats.tableId, tableId));
  });
}
