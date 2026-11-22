import "server-only";

import { TRPCError } from "@trpc/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { BETTING_WINDOW_MS, TURN_WINDOW_MS } from "@/lib/blackjack/constants";
import { getDb, type DbTransaction } from "@/server/db";
import { profiles, roundHands, rounds } from "@/server/db/schema";
import { drawCard, handValue, isBlackjack, settleHand, shuffledDeck } from "./rules";
import { activeRound, lockOpenTable, requireSeat } from "./tables";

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
  const next = hands.find((hand) => hand.status === "waiting" && hand.playerId);
  if (!next || isBlackjack(round.dealerCards)) {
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
    await requireSeat(tx, tableId, playerId);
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
    const seat = await requireSeat(tx, tableId, playerId);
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
    await requireSeat(tx, tableId, playerId);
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
    if (hand.status === "playing") await saveRound(tx, round, { deck: round.deck });
    else await startNextTurn(tx, round, hands, now);
  });
}

export async function advanceRound(tableId: string, playerId: string) {
  return getDb().transaction(async (tx) => {
    await lockOpenTable(tx, tableId);
    await requireSeat(tx, tableId, playerId);
    // Load the active round to see whether its deadline has passed.
    const round = await tx.query.rounds.findFirst({ where: activeRound(tableId) });
    if (!round) return false;

    const now = new Date();
    if (!round.deadlineAt || round.deadlineAt > now) return false;

    const hands = await getHands(tx, round.id);
    if (round.phase === "betting") {
      await dealRound(tx, round, hands, now);
    } else {
      const hand = hands.find((entry) => entry.seatNumber === round.currentSeat);
      if (hand) {
        hand.status = "stood";
        await saveHand(tx, hand, { status: hand.status });
      }
      await startNextTurn(tx, round, hands, now);
    }
    return true;
  });
}
