import "server-only";

import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, sql, type SQL } from "drizzle-orm";
import { getDb, type DbTransaction } from "@/server/db";
import { blackjackTables, chatMessages, profiles, roundHands, roundPasses, rounds, tableSeats } from "@/server/db/schema";
import { handValue } from "./rules";
import { activeRound, assertSeat, lockOpenTable, requireSeat, seatFilter } from "./tables";

function findTableRound(tx: DbTransaction, where: SQL | undefined) {
  // Load the latest matching round fields needed by the table view.
  return tx.query.rounds.findFirst({
    columns: {
      id: true, phase: true, revision: true, currentSeat: true, deadlineAt: true, dealerCards: true,
    },
    where,
    orderBy: (round, { desc }) => [desc(round.createdAt), desc(round.id)],
  });
}

export function tableState(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    const [tableStatus] = await tx.select({ closedAt: blackjackTables.closedAt })
      .from(blackjackTables).where(eq(blackjackTables.id, tableId));
    if (!tableStatus || tableStatus.closedAt) {
      throw new TRPCError({ code: "NOT_FOUND", message: "This table is closed or unavailable." });
    }
    // Verify the caller is seated and load the table details.
    const membership = await tx.query.tableSeats.findFirst({
      where: seatFilter(tableId, playerId),
      columns: { tableId: true },
      with: { table: { columns: { id: true, name: true, ownerId: true } } },
    });
    assertSeat(membership);

    // Load seat order and display names within the runtime role's column grants.
    const seats = await tx.select({
      playerId: tableSeats.playerId,
      seatNumber: tableSeats.seatNumber,
      username: profiles.username,
    }).from(tableSeats).innerJoin(profiles, eq(profiles.id, tableSeats.playerId))
      .where(eq(tableSeats.tableId, tableId)).orderBy(asc(tableSeats.seatNumber));

    const table = membership.table;
    let round = await findTableRound(tx, activeRound(tableId));
    if (!round) round = await findTableRound(tx, eq(rounds.tableId, tableId));

    const serverTime = Date.now();
    if (!round) return { table, seats: seats.map((seat) => ({ ...seat, bettingStatus: null })), round: null, serverTime };

    let dealerCards = round.dealerCards;
    if (round.phase !== "settled") dealerCards = dealerCards.slice(0, 1);

    // Load the round's hands and display names in seat order.
    const hands = await tx.select({
      playerId: roundHands.playerId,
      seatNumber: roundHands.seatNumber,
      username: profiles.username,
      wager: roundHands.wager,
      cards: roundHands.cards,
      status: roundHands.status,
      outcome: roundHands.outcome,
      chipsReturned: roundHands.chipsReturned,
    }).from(roundHands).leftJoin(profiles, eq(profiles.id, roundHands.playerId))
      .where(eq(roundHands.roundId, round.id)).orderBy(asc(roundHands.seatNumber));

    const passes = round.phase === "betting"
      ? await tx.select({ playerId: roundPasses.playerId }).from(roundPasses).where(eq(roundPasses.roundId, round.id))
      : [];
    const bettors = new Set(hands.map((hand) => hand.playerId));
    const passed = new Set(passes.map((pass) => pass.playerId));

    return {
      table,
      seats: seats.map((seat) => ({
        ...seat,
        bettingStatus: round.phase !== "betting" ? null
          : bettors.has(seat.playerId) ? "bet" as const
          : passed.has(seat.playerId) ? "passed" as const : "pending" as const,
      })),
      round: {
        ...round,
        dealerCards,
        dealerTotal: dealerCards.length ? handValue(dealerCards) : null,
        hands: hands.map((hand) => ({ ...hand, total: hand.cards.length ? handValue(hand.cards) : null })),
      },
      serverTime,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export function chatHistory(tableId: string, playerId: string, limit: number, beforeId?: string) {
  return getDb().transaction(async (tx) => {
    await requireSeat(tx, tableId, playerId);
    const atTable = eq(chatMessages.tableId, tableId);
    let beforeCursor: SQL | undefined;
    if (beforeId) {
      // Look up the cursor's sort keys within the same table.
      const cursor = tx.select({ sentAt: chatMessages.sentAt, id: chatMessages.id })
        .from(chatMessages).where(and(atTable, eq(chatMessages.id, beforeId)));

      // Compare both sort columns in Postgres so pagination uses the composite index and keeps timestamp precision.
      beforeCursor = sql`(${chatMessages.sentAt}, ${chatMessages.id}) < (${cursor})`;
    }

    // Fetch a page of chat messages and one extra row to detect another page.
    const messages = await tx.select({
      id: chatMessages.id,
      senderId: chatMessages.senderId,
      username: profiles.username,
      message: chatMessages.message,
      sentAt: chatMessages.sentAt,
    }).from(chatMessages).leftJoin(profiles, eq(profiles.id, chatMessages.senderId))
      .where(and(atTable, beforeCursor))
      .orderBy(desc(chatMessages.sentAt), desc(chatMessages.id))
      .limit(limit + 1);

    const page = messages.slice(0, limit);
    let nextCursor = null;
    if (messages.length > limit) nextCursor = page.at(-1)?.id ?? null;
    return { messages: page, nextCursor };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export function sendMessage(tableId: string, playerId: string, message: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId, "share");
    await requireSeat(tx, tableId, playerId);
    // Save the message and return its ID.
    const [sent] = await tx.insert(chatMessages).values({ tableId, senderId: playerId, message })
      .returning({ id: chatMessages.id });
    return sent;
  });
}

export async function myProfile(playerId: string) {
  // Load the player's profile and count completed hands by outcome.
  const results = await getDb().select({
    profile: {
      id: profiles.id,
      username: profiles.username,
      chipBalance: profiles.chipBalance,
      avatarPath: profiles.avatarPath,
    },
    outcome: roundHands.outcome,
    total: count(roundHands.outcome),
  }).from(profiles).leftJoin(roundHands, eq(roundHands.playerId, profiles.id))
    .where(eq(profiles.id, playerId)).groupBy(profiles.id, roundHands.outcome);
  const profile = results[0]?.profile;
  if (!profile) throw new TRPCError({ code: "NOT_FOUND", message: "Profile unavailable." });

  return { ...profile, ...handStats(results) };
}

export function tablemateProfile(tableId: string, viewerId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await requireSeat(tx, tableId, viewerId);
    const results = await tx.select({
      username: profiles.username,
      outcome: roundHands.outcome,
      total: count(roundHands.outcome),
    }).from(tableSeats)
      .innerJoin(profiles, eq(profiles.id, tableSeats.playerId))
      .leftJoin(roundHands, eq(roundHands.playerId, tableSeats.playerId))
      .where(seatFilter(tableId, playerId))
      .groupBy(profiles.id, roundHands.outcome);

    const profile = results[0];
    if (!profile) throw new TRPCError({ code: "NOT_FOUND", message: "This player is no longer seated." });
    return { username: profile.username, ...handStats(results) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

function handStats(results: { outcome: typeof roundHands.$inferSelect.outcome; total: number }[]) {
  const totals = { win: 0, loss: 0, push: 0 };
  for (const { outcome, total } of results) {
    if (outcome) totals[outcome] = total;
  }

  return {
    gamesPlayed: totals.win + totals.loss + totals.push,
    wins: totals.win,
    losses: totals.loss,
    pushes: totals.push,
  };
}
