import "server-only";

import { TRPCError } from "@trpc/server";
import { and, asc, eq, exists, gt, gte, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { BETTING_WINDOW_MS, TURN_WINDOW_MS } from "@/lib/blackjack/constants";
import { getDb, type DbTransaction } from "@/server/db";
import { blackjackTables, profiles, roundHands, rounds, tableSeats } from "@/server/db/schema";
import { drawCard, handValue, isBlackjack, settleHand, shuffledDeck } from "./rules";
import { activeRound, lockOpenTable, notifyTable, renewSeat, requireSeat } from "./tables";

type Round = typeof rounds.$inferSelect;
type Hand = typeof roundHands.$inferSelect;
export type PlayerAction = "hit" | "stand" | "double";

async function debitChips(tx: DbTransaction, playerId: string, amount: number) {
  // Debit chips only when the current balance covers the wager.
  const [profile] = await tx.update(profiles).set({ chipBalance: sql`${profiles.chipBalance} - ${amount}` })
    .where(and(eq(profiles.id, playerId), gte(profiles.chipBalance, amount)))
    .returning({ id: profiles.id });
  if (!profile) throw new TRPCError({ code: "CONFLICT", message: "You do not have enough chips." });
}

function getHands(tx: DbTransaction, roundId: string) {
  // Load the round's hands in seat order for dealing and turn selection.
  return tx.query.roundHands.findMany({
    where: eq(roundHands.roundId, roundId),
    orderBy: (hand, { asc }) => asc(hand.seatNumber),
  });
}

async function saveRound(tx: DbTransaction, round: Pick<Round, "id" | "revision">, changes: Partial<Round>) {
  // Save the round changes and advance the revision to reject stale actions.
  await tx.update(rounds).set({ ...changes, revision: round.revision + 1 }).where(eq(rounds.id, round.id));
}

function saveHand(tx: DbTransaction, hand: Hand, changes: Partial<Hand>) {
  // Persist the hand changes as part of the round transaction.
  return tx.update(roundHands).set(changes).where(eq(roundHands.id, hand.id));
}

async function finishRound(tx: DbTransaction, round: Round, hands: Hand[], now: Date) {
  const { dealerCards, deck } = round;
  if (hands.some((hand) => hand.status !== "bust" && hand.status !== "blackjack")) {
    while (handValue(dealerCards) < 17) dealerCards.push(drawCard(deck));
  }
  for (const hand of hands) {
    const result = settleHand(hand.cards, dealerCards, hand.wager);
    if (hand.status === "waiting") hand.status = "stood";
    await saveHand(tx, hand, { ...result, status: hand.status });
    if (result.chipsReturned > 0 && hand.playerId) {
      // Credit the payout in the same transaction as the hand outcome.
      await tx.update(profiles).set({ chipBalance: sql`${profiles.chipBalance} + ${result.chipsReturned}` })
        .where(eq(profiles.id, hand.playerId));
    }
  }
  await saveRound(tx, round, {
    phase: "settled", dealerCards, deck: [], currentSeat: null, deadlineAt: null, finishedAt: now,
  });
}

async function startNextTurn(tx: DbTransaction, round: Round, hands: Hand[], now: Date) {
  if (isBlackjack(round.dealerCards)) {
    await finishRound(tx, round, hands, now);
    return;
  }

  const seats = await tx.select({ playerId: tableSeats.playerId }).from(tableSeats)
    .where(and(eq(tableSeats.tableId, round.tableId), gt(tableSeats.leaseExpiresAt, now)));
  const connected = new Set(seats.map((seat) => seat.playerId));
  let next: Hand | undefined;
  for (const hand of hands) {
    if (hand.status !== "waiting") continue;
    if (hand.playerId && connected.has(hand.playerId)) {
      next = hand;
      break;
    }
    hand.status = "stood";
    await saveHand(tx, hand, { status: hand.status });
  }

  if (!next) {
    await finishRound(tx, round, hands, now);
    return;
  }
  await saveHand(tx, next, { status: "playing" });
  await saveRound(tx, round, {
    phase: "playing",
    deck: round.deck,
    dealerCards: round.dealerCards,
    currentSeat: next.seatNumber,
    deadlineAt: new Date(now.getTime() + TURN_WINDOW_MS),
  });
}

async function dealRound(tx: DbTransaction, round: Round, hands: Hand[], now: Date) {
  if (hands.length === 0) {
    await saveRound(tx, round, { phase: "canceled", deadlineAt: null, finishedAt: now });
    return;
  }
  const deck = shuffledDeck();
  const dealerCards = [];
  for (let pass = 0; pass < 2; pass++) {
    for (const hand of hands) hand.cards.push(drawCard(deck));
    dealerCards.push(drawCard(deck));
  }
  for (const hand of hands) {
    if (isBlackjack(hand.cards)) hand.status = "blackjack";
    await saveHand(tx, hand, { cards: hand.cards, status: hand.status });
  }
  await startNextTurn(tx, { ...round, deck, dealerCards }, hands, now);
}

export async function openRound(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    await renewSeat(tx, tableId, playerId);
    // Check whether the table already has an active round.
    const existing = await tx.query.rounds.findFirst({ where: activeRound(tableId), columns: { id: true } });
    if (existing) throw new TRPCError({ code: "CONFLICT", message: "A round is already active." });
    // Open betting and record when the betting window ends.
    const [round] = await tx.insert(rounds).values({ tableId, deadlineAt: new Date(Date.now() + BETTING_WINDOW_MS) })
      .returning({ id: rounds.id });
    return round;
  });
}

export async function placeBet(tableId: string, playerId: string, roundId: string, wager: number) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    const seat = await renewSeat(tx, tableId, playerId);
    // Load the round fields needed to verify that it can accept the wager.
    const round = await tx.query.rounds.findFirst({
      where: and(eq(rounds.id, roundId), eq(rounds.tableId, tableId)),
      columns: { id: true, phase: true, deadlineAt: true, revision: true },
    });
    if (!round) throw new TRPCError({ code: "NOT_FOUND", message: "Round unavailable." });

    // Check for an existing wager so a retry cannot debit chips twice.
    const existing = await tx.query.roundHands.findFirst({
      where: and(eq(roundHands.roundId, roundId), eq(roundHands.playerId, playerId)),
      columns: { wager: true },
    });
    if (existing && existing.wager === wager) return;
    if (existing || round.phase !== "betting" || !round.deadlineAt || round.deadlineAt.getTime() <= Date.now()) {
      throw new TRPCError({ code: "CONFLICT", message: "This round cannot accept your wager." });
    }

    await debitChips(tx, playerId, wager);
    // Record the wager against the player's seat in this round.
    await tx.insert(roundHands).values({ roundId, playerId, wager, seatNumber: seat.seatNumber });
    await saveRound(tx, round, {});
  });
}

export async function playTurn(tableId: string, playerId: string, roundId: string, revision: number, action: PlayerAction) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    await renewSeat(tx, tableId, playerId);
    // Load the active round to validate the turn and apply the action.
    const round = await tx.query.rounds.findFirst({ where: activeRound(tableId) });
    const now = new Date();
    if (round?.id !== roundId || round.phase !== "playing" || round.revision !== revision
      || !round.deadlineAt || round.deadlineAt <= now) {
      throw new TRPCError({ code: "CONFLICT", message: "That turn is no longer current." });
    }

    const hands = await getHands(tx, roundId);
    const hand = hands.find((entry) => entry.seatNumber === round.currentSeat);
    if (!hand || hand.playerId !== playerId || hand.status !== "playing") {
      throw new TRPCError({ code: "FORBIDDEN", message: "It is not your turn." });
    }
    if (action === "double") {
      if (hand.cards.length !== 2) throw new TRPCError({ code: "CONFLICT", message: "Double down is only available on your first move." });
      await debitChips(tx, playerId, hand.wager);
      hand.wager *= 2;
    }

    if (action !== "stand") hand.cards.push(drawCard(round.deck));
    const value = handValue(hand.cards);
    if (value > 21) hand.status = "bust";
    else if (action !== "hit" || value === 21) hand.status = "stood";

    await saveHand(tx, hand, { cards: hand.cards, status: hand.status, wager: hand.wager });
    if (hand.status === "playing") {
      await saveRound(tx, round, { deck: round.deck });
    } else {
      await startNextTurn(tx, round, hands, now);
      await releaseExpiredSeats(tx, tableId, now);
    }
  });
}

function connectedTurnSeat(db: Pick<DbTransaction, "select">, now: Date) {
  return db.select({ playerId: tableSeats.playerId }).from(tableSeats)
    .innerJoin(roundHands, eq(roundHands.playerId, tableSeats.playerId))
    .where(and(eq(tableSeats.tableId, rounds.tableId), eq(roundHands.roundId, rounds.id),
      eq(roundHands.seatNumber, rounds.currentSeat), gt(tableSeats.leaseExpiresAt, now)));
}

function expiredUnwageredSeat(db: Pick<DbTransaction, "select">, now: Date) {
  // Keep the seat attached until its wager has been settled.
  const activeWager = db.select({ id: roundHands.id }).from(roundHands)
    .innerJoin(rounds, eq(rounds.id, roundHands.roundId))
    .where(and(activeRound(tableSeats.tableId), eq(roundHands.playerId, tableSeats.playerId)));
  return and(lte(tableSeats.leaseExpiresAt, now), notExists(activeWager));
}

function releaseExpiredSeats(tx: DbTransaction, tableId: string, now: Date) {
  return tx.delete(tableSeats)
    .where(and(eq(tableSeats.tableId, tableId), expiredUnwageredSeat(tx, now)))
    .returning({ playerId: tableSeats.playerId });
}

function roundNeedsAdvancing(db: Pick<DbTransaction, "select">, tableId: string | typeof blackjackTables.id, now: Date) {
  return and(activeRound(tableId), or(lte(rounds.deadlineAt, now),
    and(eq(rounds.phase, "playing"), notExists(connectedTurnSeat(db, now)))));
}

async function advanceLockedTable(tx: DbTransaction, tableId: string) {
  const now = new Date();
  // Use a normal select because the correlated seat query refers to the rounds table by name.
  const [round] = await tx.select().from(rounds).where(roundNeedsAdvancing(tx, tableId, now));
  if (round?.phase === "betting") {
    await dealRound(tx, round, await getHands(tx, round.id), now);
  } else if (round) {
    const hands = await getHands(tx, round.id);
    const hand = hands.find((entry) => entry.seatNumber === round.currentSeat);
    if (hand) {
      hand.status = "stood";
      await saveHand(tx, hand, { status: hand.status });
    }
    await startNextTurn(tx, round, hands, now);
  }
  const released = await releaseExpiredSeats(tx, tableId, now);
  return Boolean(round) || released.length > 0;
}

export function advanceRound(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    await requireSeat(tx, tableId, playerId);
    return advanceLockedTable(tx, tableId);
  });
}

export async function advanceDueTables() {
  const db = getDb();
  const now = new Date();
  const dueRound = db.select({ id: rounds.id }).from(rounds).where(roundNeedsAdvancing(db, blackjackTables.id, now));
  const dueSeat = db.select({ playerId: tableSeats.playerId }).from(tableSeats)
    .where(and(eq(tableSeats.tableId, blackjackTables.id), expiredUnwageredSeat(db, now)));
  const tables = await db.select({ id: blackjackTables.id }).from(blackjackTables)
    .where(and(isNull(blackjackTables.closedAt), or(exists(dueRound), exists(dueSeat))))
    .orderBy(asc(blackjackTables.id)).limit(50);

  let failed = 0;
  let changed = 0;
  for (const { id } of tables) {
    try {
      const updated = await db.transaction(async (tx) => {
        const [table] = await tx.select({ id: blackjackTables.id }).from(blackjackTables)
          .where(and(eq(blackjackTables.id, id), isNull(blackjackTables.closedAt)))
          .for("update", { skipLocked: true });
        return table ? advanceLockedTable(tx, id) : false;
      });
      if (updated) {
        changed++;
        await notifyTable(id);
      }
    } catch (error) {
      failed++;
      console.error("Could not advance a blackjack table.", { tableId: id, error });
    }
  }
  return { changed, failed };
}
