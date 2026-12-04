"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLiveTable } from "@/lib/blackjack/use-live-table";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/provider";
import { TableChat } from "./table-chat";
import { TableControls } from "./table-controls";
import { TablemateProfile } from "./tablemate-profile";
import { TableSurface } from "./table-surface";
import { playCardSound, useDealerReveal, useOpeningDeal } from "./use-opening-deal";

export function BlackjackTable({ tableId }: { tableId: string }) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const state = useLiveTable(tableId);
  const [dealAudio, setDealAudio] = useState<HTMLAudioElement | null>(null);
  const dealtCards = useOpeningDeal(state.data, dealAudio);
  const dealerReveal = useDealerReveal(state.data, state.dataUpdatedAt, dealAudio);
  const dealerCards = dealerReveal.count;
  const leave = trpc.blackjack.leaveTable.useMutation();
  const close = trpc.blackjack.closeTable.useMutation();
  const open = trpc.blackjack.openRound.useMutation();
  const bet = trpc.blackjack.bet.useMutation();
  const pass = trpc.blackjack.pass.useMutation();
  const play = trpc.blackjack.play.useMutation();
  const { user } = useAuth();
  const profile = trpc.blackjack.profile.useQuery(undefined, { enabled: Boolean(state.data && user) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const submitting = useRef(false);
  const observedRound = useRef<{ id: string; settled: boolean } | null>(null);
  const pendingResult = useRef<{ id: string; outcome: "win" | "loss" } | null>(null);
  const resultAudio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (state.error?.data?.code !== "NOT_FOUND") return;
    void utils.blackjack.lobby.invalidate();
    router.replace("/");
  }, [router, state.error, utils]);

  useEffect(() => {
    function enableSounds() {
      document.removeEventListener("pointerdown", enableSounds);
      document.removeEventListener("keydown", enableSounds);
      const audio = new Audio("/audio/card-place-2.ogg");
      audio.volume = 0.35;
      setDealAudio(audio);
    }
    document.addEventListener("pointerdown", enableSounds, { once: true });
    document.addEventListener("keydown", enableSounds, { once: true });
    return () => {
      document.removeEventListener("pointerdown", enableSounds);
      document.removeEventListener("keydown", enableSounds);
    };
  }, []);

  useEffect(() => {
    const round = state.data?.round;
    if (!state.data) return;
    const previous = observedRound.current;
    if (round?.phase === "settled" && previous && (!previous.settled || previous.id !== round.id)) {
      const outcome = round.hands.find((hand) => hand.playerId === user?.id)?.outcome;
      if (outcome === "win" || outcome === "loss") {
        pendingResult.current = { id: round.id, outcome };
      }
    }
    observedRound.current = round ? { id: round.id, settled: round.phase === "settled" } : null;
    if (pendingResult.current && pendingResult.current.id !== round?.id) pendingResult.current = null;
    if (pendingResult.current && dealtCards === undefined && dealerCards === undefined) {
      const { outcome } = pendingResult.current;
      pendingResult.current = null;
      if (dealAudio) {
        resultAudio.current?.pause();
        const audio = new Audio(`/audio/${outcome}.wav`);
        audio.volume = 0.35;
        resultAudio.current = audio;
        playCardSound(audio);
      }
    }
  }, [state.data, user?.id, dealtCards, dealerCards, dealAudio]);

  useEffect(() => () => {
    resultAudio.current?.pause();
  }, []);

  async function runAction(action: () => Promise<unknown>, fallback: string, goToLobby = false) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    let navigated = false;
    try {
      await action();
      if (goToLobby) {
        await utils.blackjack.lobby.invalidate();
        router.push("/");
        navigated = true;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      if (!navigated) {
        await Promise.all([
          utils.blackjack.state.invalidate({ tableId }),
          utils.blackjack.profile.invalidate(),
        ]);
      }
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!state.data && (state.isPending || state.isFetching))
    return <p role="status">Loading your table…</p>;
  if (!state.data || state.error?.data?.code === "FORBIDDEN" || state.error?.data?.code === "NOT_FOUND"
    || state.error?.data?.code === "UNAUTHORIZED")
    return (
      <Card className="space-y-4">
        <h1 className="text-xl font-semibold">Table unavailable</h1>
        <p role="alert" className="text-muted-foreground">
          {state.error?.message ||
            "This table is unavailable or your seat has expired."}
        </p>
        <div className="flex gap-4">
          <Button onClick={() => void state.refetch()}>Try again</Button>
          <Link
            href="/"
            className="self-center text-sm font-semibold text-primary underline underline-offset-4"
          >
            Back to lobby
          </Link>
        </div>
      </Card>
    );
  const { round } = state.data;
  const active = round?.phase === "betting" || round?.phase === "playing";
  const hasWager = active && round.hands.some((hand) => hand.playerId === user?.id);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight break-words">
            {state.data.table.name}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {user?.id === state.data.table.ownerId && (
            <Button
              className="bg-destructive text-destructive-foreground"
              onClick={() => void runAction(() => close.mutateAsync({ tableId }), "Could not close the table.", true)}
              disabled={busy || active || dealerReveal.locked}
            >
              {close.isPending ? "Closing…" : "Close table"}
            </Button>
          )}
          <Button
            onClick={() => void runAction(() => leave.mutateAsync({ tableId }), "Could not leave the table.", true)}
            disabled={busy || hasWager}
          >
            {leave.isPending ? "Leaving…" : "Leave table"}
          </Button>
        </div>
      </div>
      <div className="grid gap-4">
        <div className="space-y-2 md:order-2">
          <TableControls
            key={round?.id ?? "waiting"}
            state={state.data}
            playerId={user?.id}
            balance={dealerCards === undefined && profile.data?.id === user?.id ? profile.data?.chipBalance : undefined}
            receivedAt={state.dataUpdatedAt}
            busy={busy || state.isError}
            dealing={dealtCards !== undefined || dealerCards !== undefined}
            revealLocked={dealerReveal.locked}
            onOpen={() => void runAction(() => open.mutateAsync({ tableId }), "Could not open betting.")}
            onBet={(wager) => round && void runAction(() => bet.mutateAsync({ tableId, roundId: round.id, wager }), "Could not place your bet.")}
            onPass={() => round && void runAction(() => pass.mutateAsync({ tableId, roundId: round.id }), "Could not pass.")}
            onPlay={(action) => round && void runAction(() => play.mutateAsync({
              tableId, roundId: round.id, revision: round.revision, action,
            }), "Could not play your turn.")}
          />
          {(error || state.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {error || "Connection interrupted. Game controls will return when the table refreshes."}
            </p>
          )}
        </div>
        <TableSurface
          state={state.data}
          playerId={user?.id}
          dealtCards={dealtCards}
          dealerCardsShown={dealerCards}
          onViewProfile={setSelectedPlayerId}
        />
      </div>
      <TableChat key={tableId} tableId={tableId} />
      {selectedPlayerId && (
        <TablemateProfile
          key={selectedPlayerId}
          tableId={tableId}
          playerId={selectedPlayerId}
          onClose={() => setSelectedPlayerId(null)}
        />
      )}
    </div>
  );
}
