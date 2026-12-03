"use client";

import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc/client";

export function TablemateProfile({ tableId, playerId, onClose }: {
  tableId: string;
  playerId: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const profile = trpc.blackjack.tablemateProfile.useQuery({ tableId, playerId }, {
    retry: false,
  });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const name = profile.data?.username?.trim() || "Player";
  const stats = profile.data && [
    ["Hands played", profile.data.gamesPlayed],
    ["Wins", profile.data.wins],
    ["Losses", profile.data.losses],
    ["Pushes", profile.data.pushes],
  ] as const;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[min(24rem,calc(100%-2rem))] space-y-4 rounded-lg border bg-card p-5 text-card-foreground shadow-lg backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold">Player profile</h2>
        <Button type="button" onClick={() => dialog.current?.close()}>Close</Button>
      </div>
      {profile.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">Loading profile…</p>
      ) : profile.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {profile.error.data?.code === "NOT_FOUND" ? "This player is no longer seated." : "Could not load this profile."}
        </p>
      ) : stats && (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-muted font-semibold">
              {Array.from(name).slice(0, 2).join("").toUpperCase()}
            </span>
            <p className="font-semibold wrap-anywhere">{name}</p>
          </div>
          <dl className="grid grid-cols-2 gap-2">
            {stats.map(([label, value]) => (
              <div key={label} className="rounded-md bg-muted p-3">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="font-semibold tabular-nums">{value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </dialog>
  );
}
