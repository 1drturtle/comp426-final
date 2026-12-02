"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLiveTable } from "@/lib/blackjack/use-live-table";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/provider";

export function TableWaitingRoom({ tableId }: { tableId: string }) {
  const router = useRouter();
  const utils = trpc.useUtils();
  const state = useLiveTable(tableId);
  const leave = trpc.blackjack.leaveTable.useMutation();
  const close = trpc.blackjack.closeTable.useMutation();
  const { user } = useAuth();
  const [error, setError] = useState("");

  async function leaveTable() {
    setError("");
    try {
      await leave.mutateAsync({ tableId });
      await utils.blackjack.lobby.invalidate();
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not leave the table.",
      );
    }
  }

  async function closeTable() {
    setError("");
    try {
      await close.mutateAsync({ tableId });
      await utils.blackjack.lobby.invalidate();
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not close the table.",
      );
    }
  }

  if (!state.data && (state.isPending || state.isFetching))
    return <p role="status">Loading your table…</p>;
  if (state.isError || !state.data)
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
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight break-words">
            {state.data.table.name}
          </h1>
          <p className="mt-2 text-muted-foreground">Waiting at the table</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user?.id === state.data.table.ownerId && (
            <Button
              className="bg-destructive text-destructive-foreground"
              onClick={() => void closeTable()}
              disabled={close.isPending || leave.isPending}
            >
              {close.isPending ? "Closing…" : "Close table"}
            </Button>
          )}
          <Button
            onClick={() => void leaveTable()}
            disabled={leave.isPending || close.isPending}
          >
            {leave.isPending ? "Leaving…" : "Leave table"}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div
        aria-label="Game table"
        className="min-h-80 rounded-xl border bg-card shadow-sm"
      />
    </div>
  );
}
