"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SEATS_PER_TABLE } from "@/lib/blackjack/constants";
import { useAuth } from "@/lib/auth/provider";
import { trpc } from "@/lib/trpc/client";

export function Lobby() {
  const { user, isLoading, isConfigured } = useAuth();

  if (!isConfigured) {
    return (
      <p role="alert">
        Authentication is not configured. Set the Supabase environment variables
        to continue.
      </p>
    );
  }
  if (isLoading) return <p role="status">Checking your session…</p>;
  if (!user)
    return (
      <Card className="max-w-xl space-y-4">
        <h2 className="text-xl font-semibold">Pull up a chair</h2>
        <p className="text-muted-foreground">
          Log in or create an account to join a table and play with friends.
        </p>
        <Link
          href="/login"
          className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Log in or sign up
        </Link>
      </Card>
    );
  return <LobbyContent />;
}

function LobbyContent() {
  const router = useRouter();
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const lobby = trpc.blackjack.lobby.useQuery(undefined, {
    refetchInterval: 10_000,
    refetchOnWindowFocus: "always",
  });
  const profile = trpc.blackjack.profile.useQuery();
  const create = trpc.blackjack.createTable.useMutation();
  const join = trpc.blackjack.joinTable.useMutation();
  const pending = create.isPending || join.isPending;
  const seatedTableId = lobby.data?.seatedTableId;

  async function createTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || pending || seatedTableId) return;
    setError("");
    try {
      const table = await create.mutateAsync({ name: trimmed });
      await utils.blackjack.lobby.invalidate();
      router.push(`/tables/${table.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create the table.",
      );
      void lobby.refetch();
    }
  }

  async function joinTable(tableId: string) {
    if (pending) return;
    setError("");
    try {
      await join.mutateAsync({ tableId });
      await utils.blackjack.lobby.invalidate();
      router.push(`/tables/${tableId}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not join the table.",
      );
      void lobby.refetch();
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold">Lobby</h2>
          <p className="mt-1 text-muted-foreground">
            Find a table or start one for your friends.
          </p>
        </div>
        {profile.data && (
          <p className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold">
            {profile.data.chipBalance.toLocaleString()} chips
          </p>
        )}
        {profile.isError && (
          <p role="alert" className="text-sm text-destructive">
            Could not load your chip balance.
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {lobby.isPending ? (
        <p role="status">Loading tables…</p>
      ) : lobby.isError ? (
        <Card className="space-y-3">
          <p role="alert">Could not load tables: {lobby.error.message}</p>
          <Button onClick={() => void lobby.refetch()}>Try again</Button>
        </Card>
      ) : (
        <>
          {seatedTableId && (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <p>
                You already have a seat. Return to your table before joining
                another.
              </p>
              <Button
                disabled={pending}
                onClick={() => void joinTable(seatedTableId)}
              >
                Return to table
              </Button>
            </Card>
          )}
          <Card>
            <h3 className="text-lg font-semibold">Create a table</h3>
            <form
              onSubmit={createTable}
              className="mt-4 flex flex-col gap-3 sm:flex-row"
            >
              <label htmlFor="table-name" className="sr-only">
                Table name
              </label>
              <Input
                id="table-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Give your table a name"
                maxLength={60}
                required
                disabled={pending || !!seatedTableId}
              />
              <Button
                type="submit"
                disabled={pending || !!seatedTableId || !name.trim()}
              >
                {create.isPending ? "Creating…" : "Create table"}
              </Button>
            </form>
          </Card>
          <section aria-labelledby="tables-heading">
            <h3 id="tables-heading" className="mb-4 text-lg font-semibold">
              Open tables
            </h3>
            {lobby.data.tables.length === 0 ? (
              <Card>
                <p className="text-muted-foreground">
                  No open tables yet. Create one to get started.
                </p>
              </Card>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {lobby.data.tables.map((table) => {
                  const own = table.id === seatedTableId;
                  const full = table.seatsTaken >= SEATS_PER_TABLE;
                  return (
                    <Card
                      key={table.id}
                      className="flex flex-col items-start gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <h4 className="break-words font-semibold">
                          {table.name}
                        </h4>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Hosted by {table.ownerName || "Unknown player"}
                        </p>
                        <p className="mt-2 text-sm">
                          {table.seatsTaken} / {SEATS_PER_TABLE} seats occupied
                        </p>
                      </div>
                      <Button
                        disabled={
                          pending || (!own && (full || !!seatedTableId))
                        }
                        onClick={() => void joinTable(table.id)}
                      >
                        {own
                          ? "Return to table"
                          : full
                            ? "Table full"
                            : "Join table"}
                      </Button>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
