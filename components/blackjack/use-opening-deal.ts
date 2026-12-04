import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TableState } from "./table-surface";
import { DEALER_CARD_INTERVAL_MS, dealerRevealEnd, OPENING_CARD_INTERVAL_MS } from "@/lib/blackjack/constants";

const cardInterval = OPENING_CARD_INTERVAL_MS;
const reducedMotion = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(onChange: () => void) {
  const query = window.matchMedia(reducedMotion);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function playCardSound(audio: HTMLAudioElement) {
  audio.currentTime = 0;
  void audio.play().catch(() => {
    // The deal can continue if the browser blocks or cannot load the sound.
  });
}

export function useOpeningDeal(data: TableState | undefined, audio: HTMLAudioElement | null) {
  const reduceMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    () => window.matchMedia(reducedMotion).matches,
    () => false,
  );
  const round = data?.round;
  const roundId = round?.id;
  const hasCards = Boolean(round?.dealerCards.length);
  const previousRound = useRef<TableState["round"]>(null);
  useEffect(() => {
    if (!data) return;
    const previous = previousRound.current;
    const current = data.round;
    if (audio && previous?.id === current?.id && previous?.phase === "playing" && current) {
      const addedCard = current.hands.some((hand) => {
        const oldHand = previous.hands.find((entry) =>
          entry.seatNumber === hand.seatNumber && entry.playerId === hand.playerId);
        return oldHand && hand.cards.length > oldHand.cards.length;
      });
      if (addedCard) playCardSound(audio);
    }
    previousRound.current = current;
  }, [audio, data]);
  const [deal, setDeal] = useState({
    observed: Boolean(data), roundId, hasCards, steps: 0, revealed: 0,
  });

  if (data && (!deal.observed || roundId !== deal.roundId || hasCards !== deal.hasCards)) {
    const steps = 2 * ((round?.hands.length ?? 0) + 1) + 1;
    const timeLeft = round?.deadlineAt ? Date.parse(round.deadlineAt) - data.serverTime : Infinity;
    const canAnimate = round?.phase === "playing" ? timeLeft > steps * cardInterval + 3000
      : round?.phase === "settled" && timeLeft >= steps * cardInterval;
    const animate = deal.observed && canAnimate && hasCards
      && (roundId !== deal.roundId || !deal.hasCards);
    setDeal({ observed: true, roundId, hasCards, steps: animate ? steps : 0, revealed: 0 });
  }

  const { steps, revealed } = deal;
  const dealing = !reduceMotion && revealed < steps;
  useEffect(() => {
    if (!dealing) return;
    const timer = window.setTimeout(() => {
      if (audio && revealed + 1 < steps) playCardSound(audio);
      setDeal((previous) => ({ ...previous, revealed: previous.revealed + 1 }));
    }, cardInterval);
    return () => window.clearTimeout(timer);
  }, [audio, dealing, revealed, roundId, steps]);

  return dealing ? revealed : undefined;
}

export function useDealerReveal(
  data: TableState | undefined,
  receivedAt: number,
  audio: HTMLAudioElement | null,
) {
  const reduceMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    () => window.matchMedia(reducedMotion).matches,
    () => false,
  );
  const round = data?.round;
  const start = round?.phase === "settled" && round.deadlineAt ? new Date(round.deadlineAt).getTime() : null;
  const [clock, setClock] = useState<{ receivedAt: number; elapsed: number }>();
  useEffect(() => {
    if (start === null) return;
    const timer = window.setInterval(() => {
      setClock({ receivedAt, elapsed: Math.max(0, Date.now() - receivedAt) });
    }, 100);
    return () => window.clearInterval(timer);
  }, [receivedAt, start]);

  const elapsed = clock?.receivedAt === receivedAt ? clock.elapsed : 0;
  const now = (data?.serverTime ?? 0) + elapsed;
  const cardCount = round?.dealerCards.length ?? 0;
  const locked = start !== null && now < dealerRevealEnd(start, cardCount);
  const count = start !== null && !reduceMotion && now < start + cardCount * DEALER_CARD_INTERVAL_MS
    ? Math.min(cardCount, 1 + Math.max(0, Math.floor((now - start) / DEALER_CARD_INTERVAL_MS)))
    : undefined;

  const previous = useRef<{ id: string | undefined; count: number | undefined }>({ id: undefined, count: undefined });
  useEffect(() => {
    if (audio && previous.current.id === round?.id && previous.current.count !== undefined
      && count !== undefined && count > previous.current.count) {
      playCardSound(audio);
    }
    previous.current = { id: round?.id, count };
  }, [audio, count, round?.id]);

  return { count, locked };
}
