import type { inferRouterOutputs } from "@trpc/server";
import { Card } from "@/components/ui/card";
import { SEATS_PER_TABLE } from "@/lib/blackjack/constants";
import { cn } from "@/lib/utils";
import type { AppRouter } from "@/server/api/root";

export type TableState = inferRouterOutputs<AppRouter>["blackjack"]["state"];
type Round = NonNullable<TableState["round"]>;
type PlayingCard = Round["dealerCards"][number];

const suitMarks = { clubs: "♣", diamonds: "♦", hearts: "♥", spades: "♠" };
const seatPositions = ["md:mt-0", "md:mt-7", "md:mt-12", "md:mt-7", "md:mt-0"];
const cardFrame = "grid h-12 w-9 shrink-0 place-items-center rounded-md border shadow-sm motion-safe:animate-[blackjack-card-arrive_260ms_ease-out_both]";

function PlayingCards({ cards, hidden = false }: { cards: PlayingCard[]; hidden?: boolean }) {
  return (
    <ul className="flex flex-wrap justify-center gap-1" aria-label="Cards">
      {cards.map(({ rank, suit }, index) => (
        <li key={index} className={cn(cardFrame, "border-stone-300 bg-stone-50 font-bold",
          suit === "hearts" || suit === "diamonds" ? "text-red-700" : "text-stone-900")}>
          <span className="sr-only">{rank} of {suit}</span>
          <span aria-hidden="true">{rank}{suitMarks[suit]}</span>
        </li>
      ))}
      {hidden && (
        <li key="hidden" className={cn(cardFrame, "border-stone-300 bg-red-950 bg-[repeating-linear-gradient(45deg,transparent_0_3px,#9b3948_3px_4px)]")}>
          <span className="sr-only">Face-down card</span>
        </li>
      )}
    </ul>
  );
}

function Seat({ seat, hand, seatNumber, mine, active, openingCount, revealing, onViewProfile }: {
  seat: TableState["seats"][number] | undefined;
  hand: Round["hands"][number] | undefined;
  seatNumber: number;
  mine: boolean;
  active: boolean;
  openingCount?: number;
  revealing: boolean;
  onViewProfile: (playerId: string) => void;
}) {
  const name = seat?.username || hand?.username || (seat || hand ? `Player ${seatNumber}` : "Open seat");
  const cards = openingCount === undefined ? hand?.cards : hand?.cards.slice(0, openingCount);
  return (
    <li className={seatPositions[seatNumber - 1]}>
      <Card className={cn("h-full min-w-0 space-y-2 rounded-lg border-emerald-600/50 bg-emerald-950/85 p-3 text-center text-emerald-50",
        active && "border-amber-300 ring-2 ring-amber-300")}>
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200">
          Seat {seatNumber}{mine ? " · You" : ""}
        </p>
        {seat && !mine ? (
          <p className="min-w-0">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={`View ${name}'s profile`}
              className="max-w-full rounded-sm font-bold wrap-anywhere underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
              onClick={() => onViewProfile(seat.playerId)}
            >
              {name}
            </button>
          </p>
        ) : <p className="break-words font-bold">{name}</p>}
        {active && <p className="text-sm font-semibold text-amber-200">{mine ? "Your turn" : "Playing"}</p>}
        {seat?.bettingStatus === "pending" && <p className="text-sm text-emerald-200">Choosing wager</p>}
        {seat?.bettingStatus === "passed" && <p className="text-sm text-emerald-200">Passed</p>}
        {hand && (
          <>
            <p className="text-sm">{hand.wager.toLocaleString()} chips wagered</p>
            {cards && cards.length > 0 && <PlayingCards cards={cards} />}
            {openingCount === undefined && hand.total !== null && (
              <p className="text-sm">
                Total {hand.total}{hand.status === "blackjack" ? " · Blackjack" : hand.status === "bust" ? " · Bust" : ""}
              </p>
            )}
            {openingCount === undefined && !revealing && hand.outcome && (
              <p className="text-sm font-bold text-amber-100">
                {hand.outcome === "win" ? "Win" : hand.outcome === "loss" ? "Loss" : "Push"}
                {" · "}{hand.chipsReturned?.toLocaleString()} returned
              </p>
            )}
          </>
        )}
      </Card>
    </li>
  );
}

export function TableSurface({ state, playerId, dealtCards, dealerCardsShown, onViewProfile }: {
  state: TableState;
  playerId?: string;
  dealtCards?: number;
  dealerCardsShown?: number;
  onViewProfile: (playerId: string) => void;
}) {
  const { round, seats } = state;
  const dealing = dealtCards !== undefined;
  const hands = round?.hands ?? [];
  const positions = hands.length + 1;
  // The opening deal visits each wagered seat in order, then the dealer, twice.
  const openingCount = (position: number) => dealtCards === undefined ? undefined
    : Math.floor((dealtCards + positions - position - 1) / positions);
  const dealerCount = openingCount(hands.length);
  const dealerCards = dealing ? round?.dealerCards.slice(0, dealerCount ? 1 : 0)
    : dealerCardsShown !== undefined ? round?.dealerCards.slice(0, dealerCardsShown) : round?.dealerCards;
  const hidden = dealing ? (dealerCount ?? 0) >= 2
    : dealerCardsShown === 1 || (dealerCardsShown === undefined && round?.phase === "playing");
  return (
    <section aria-label="Blackjack table" className="rounded-3xl border border-amber-950 bg-linear-to-b from-[#7d492b] via-[#392015] to-[#21120e] p-2 shadow-xl sm:p-4 md:rounded-[2.75rem]">
      <div className="rounded-[inherit] border-2 border-amber-400/60 bg-radial-[at_50%_20%] from-[#1b654a] to-[#082d22] px-3 py-6 text-emerald-50 sm:px-5">
        <div className="mb-6 min-h-24 space-y-2 text-center">
          <h2 className="font-serif text-2xl font-bold">Dealer</h2>
          {dealerCards && dealerCards.length > 0 && <PlayingCards cards={dealerCards} hidden={hidden} />}
          {!dealing && dealerCardsShown === undefined && round?.dealerTotal != null && <p className="text-sm">{hidden ? "Showing" : "Total"} {round.dealerTotal}</p>}
        </div>
        <ol className="grid items-start gap-2 md:grid-cols-5" aria-label="Seats">
          {Array.from({ length: SEATS_PER_TABLE }, (_, index) => {
            const seatNumber = index + 1;
            const seat = seats.find((entry) => entry.seatNumber === seatNumber);
            const hand = hands.find((entry) => entry.seatNumber === seatNumber
              && (!seat || entry.playerId === seat.playerId));
            return <Seat key={seatNumber} seat={seat} hand={hand} seatNumber={seatNumber}
              mine={Boolean(playerId && seat?.playerId === playerId)}
              active={!dealing && round?.phase === "playing" && round.currentSeat === seatNumber}
              revealing={dealerCardsShown !== undefined}
              onViewProfile={onViewProfile}
              openingCount={hand ? openingCount(hands.indexOf(hand)) : undefined} />;
          })}
        </ol>
      </div>
    </section>
  );
}
