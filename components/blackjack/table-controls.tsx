import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { WAGER_PRESETS } from "@/lib/blackjack/constants";
import { cn } from "@/lib/utils";
import type { PlayerAction } from "@/server/blackjack/rounds";
import type { TableState } from "./table-surface";

const control = "min-h-11 border border-stone-500 bg-stone-700 text-white focus-visible:outline-amber-300";
const primary = "min-h-11 bg-amber-300 text-stone-950 focus-visible:outline-amber-300";
const moves = [
  { action: "hit", label: "Hit" },
  { action: "stand", label: "Stand" },
  { action: "double", label: "Double" },
] as const;

function useSecondsLeft(deadline: number | null, serverTime: number, receivedAt: number) {
  const [clock, setClock] = useState<{ receivedAt: number; elapsed: number }>();
  useEffect(() => {
    if (deadline === null) return;
    const timer = window.setInterval(() => {
      setClock({ receivedAt, elapsed: Math.max(0, Date.now() - receivedAt) });
    }, 200);
    return () => window.clearInterval(timer);
  }, [deadline, receivedAt]);
  if (deadline === null) return null;
  const elapsed = clock?.receivedAt === receivedAt ? clock.elapsed : 0;
  return Math.max(0, Math.ceil((deadline - serverTime - elapsed) / 1000));
}

export function TableControls({ state, playerId, balance, receivedAt, busy, dealing, revealLocked, onOpen, onBet, onPass, onPlay }: {
  state: TableState;
  playerId?: string;
  balance?: number;
  receivedAt: number;
  busy: boolean;
  dealing: boolean;
  revealLocked: boolean;
  onOpen: () => void;
  onBet: (wager: number) => void;
  onPass: () => void;
  onPlay: (action: PlayerAction) => void;
}) {
  const [selected, setSelected] = useState<number>();
  const { round, seats, serverTime } = state;
  const seat = seats.find((entry) => entry.playerId === playerId);
  const hand = round?.hands.find((entry) => entry.playerId === playerId);
  const activePlayer = seats.find((entry) => entry.seatNumber === round?.currentSeat);
  const betting = round?.phase === "betting";
  const playing = round?.phase === "playing";
  const seconds = useSecondsLeft((betting || playing) && round?.deadlineAt ? new Date(round.deadlineAt).getTime() : null, serverTime, receivedAt);
  const myTurn = playing && hand?.status === "playing" && seat?.seatNumber === round.currentSeat;
  const canDouble = hand?.cards.length === 2 && balance !== undefined && balance >= hand.wager;
  const mayBet = betting && seat?.bettingStatus === "pending";
  const disabled = busy || dealing || !seat || seconds === 0;
  const canAffordMinimum = balance !== undefined && balance >= WAGER_PRESETS[0];

  let status = "Waiting for a round";
  if (betting) {
    status = seat?.bettingStatus === "bet" ? "Bet placed. Waiting for players."
      : seat?.bettingStatus === "passed" ? "Passed. Waiting for players." : "Betting is open";
  } else if (playing) {
    status = myTurn ? "Your turn" : `Turn: ${activePlayer?.username || `Seat ${round.currentSeat}`}`;
  } else if (round?.phase === "settled") {
    status = "Round settled";
  } else if (round?.phase === "canceled") {
    status = "Round canceled · No wagers placed";
  }
  if (seconds === 0) status = betting ? "Betting closed" : "Turn ended";
  if (dealing) status = "Dealing cards…";

  return (
    <section aria-label="Game controls" className="space-y-4 rounded-2xl border border-stone-600 bg-stone-900 p-4 text-stone-100 shadow-lg sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <p aria-live="polite" className="font-semibold">{status}</p>
          {seconds !== null && (
            <span role="timer" className="rounded border border-stone-600 bg-stone-950 px-2 py-1 font-mono text-sm tabular-nums text-amber-200">
              {seconds}s
            </span>
          )}
        </div>
        <p className="text-sm text-stone-200">
          Balance <strong className="text-amber-200">{balance === undefined ? "Unavailable" : `${balance.toLocaleString()} chips`}</strong>
        </p>
      </div>
      {mayBet && (
        <>
          <div role="group" aria-label="Wager amounts" className="flex flex-wrap gap-2">
            {WAGER_PRESETS.map((wager) => (
              <Button key={wager} className={cn(control, "min-w-11 rounded-full border-2",
                selected === wager && "border-amber-300 bg-amber-200 text-stone-950")}
                aria-label={`${wager} chips`} aria-pressed={selected === wager}
                disabled={disabled || balance === undefined || balance < wager} onClick={() => setSelected(wager)}>
                {wager}
              </Button>
            ))}
          </div>
          {balance !== undefined && !canAffordMinimum && <p className="text-sm text-stone-300">You need at least 2 chips to bet.</p>}
          <div className="flex flex-wrap gap-2">
            <Button className={primary} disabled={disabled || selected === undefined || balance === undefined || balance < selected}
              onClick={() => { if (selected !== undefined) onBet(selected); }}>
              Place Bet
            </Button>
            <Button className={control} disabled={disabled} onClick={onPass}>Pass</Button>
          </div>
        </>
      )}
      {playing && (
        <div role="group" aria-label="Turn actions" className="flex flex-wrap gap-2">
          {moves.map(({ action, label }) => (
            <Button key={action} className={action === "hit" ? primary : control}
              disabled={disabled || !myTurn || (action === "double" && !canDouble)} onClick={() => onPlay(action)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      {!betting && !playing && (
        <Button className={primary} disabled={disabled || revealLocked} onClick={onOpen}>Open Betting</Button>
      )}
    </section>
  );
}
