import { randomInt } from "node:crypto";

const suits = ["clubs", "diamonds", "hearts", "spades"] as const;
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;

export type Card = { rank: typeof ranks[number]; suit: typeof suits[number] };

export function shuffledDeck(): Card[] {
  const deck = suits.flatMap((suit) => ranks.map((rank) => ({ suit, rank })));
  for (let index = deck.length - 1; index > 0; index--) {
    const swap = randomInt(index + 1);
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return deck;
}

export function drawCard(deck: Card[]) {
  const card = deck.pop();
  if (!card) throw new Error("Blackjack deck exhausted.");
  return card;
}

export function handValue(cards: Card[]) {
  let total = 0;
  let aces = 0;
  for (const { rank } of cards) {
    if (rank === "A") aces++;
    total += Math.min(ranks.indexOf(rank) + 1, 10);
  }
  if (aces > 0 && total + 10 <= 21) return total + 10;
  return total;
}

export function isBlackjack(cards: Card[]) {
  return cards.length === 2 && handValue(cards) === 21;
}

export function settleHand(cards: Card[], dealerCards: Card[], wager: number) {
  const player = handValue(cards);
  const dealer = handValue(dealerCards);
  const playerBlackjack = isBlackjack(cards);
  const dealerBlackjack = isBlackjack(dealerCards);

  if (player > 21 || (dealerBlackjack && !playerBlackjack)) {
    return { outcome: "loss", chipsReturned: 0 } as const;
  }
  if (playerBlackjack && !dealerBlackjack) {
    return { outcome: "win", chipsReturned: wager * 5 / 2 } as const;
  }
  if (dealer > 21 || player > dealer) return { outcome: "win", chipsReturned: wager * 2 } as const;
  if (player === dealer) return { outcome: "push", chipsReturned: wager } as const;
  return { outcome: "loss", chipsReturned: 0 } as const;
}
