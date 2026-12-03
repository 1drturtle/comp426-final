"use client";

import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc/client";

export function TableChat({ tableId }: { tableId: string }) {
  const titleId = useId();
  const inputId = useId();
  const utils = trpc.useUtils();
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const followLatest = useRef(true);
  const chat = trpc.blackjack.chat.useInfiniteQuery({ tableId }, {
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: (failures, error) => !isAccessError(error.data?.code) && failures < 2,
  });
  const send = trpc.blackjack.sendMessage.useMutation();
  const messages = [...new Map(
    chat.data?.pages.flatMap((page) => page.messages.map((message) => [message.id, message] as const)),
  ).values()].reverse();

  useLayoutEffect(() => {
    if (log.current && followLatest.current) log.current.scrollTop = log.current.scrollHeight;
  }, [chat.data]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || sending.current) return;
    sending.current = true;
    try {
      await send.mutateAsync({ tableId, message });
      setDraft((current) => current === draft ? "" : current);
      followLatest.current = true;
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
      await utils.blackjack.chat.invalidate({ tableId });
    } catch {
      // The mutation exposes the error below and the draft stays available for a retry.
    } finally {
      sending.current = false;
    }
  }

  if (isAccessError(chat.error?.data?.code) || isAccessError(send.error?.data?.code)) {
    return (
      <Card role="region" aria-labelledby={titleId} className="space-y-2">
        <h2 id={titleId} className="font-semibold">Table chat</h2>
        <p role="status" className="text-sm text-muted-foreground">Take a seat to use chat.</p>
      </Card>
    );
  }

  return (
    <Card role="region" aria-labelledby={titleId} className="min-w-0 space-y-3 p-4">
      <h2 id={titleId} className="font-semibold">Table chat</h2>
      {chat.hasNextPage && (
        <Button
          className="w-full bg-muted text-foreground"
          disabled={chat.isFetching}
          onClick={() => {
            followLatest.current = false;
            void chat.fetchNextPage();
          }}
        >
          {chat.isFetchingNextPage ? "Loading…" : "Load older messages"}
        </Button>
      )}
      <div
        ref={log}
        role="log"
        aria-labelledby={titleId}
        tabIndex={0}
        className="h-48 overflow-y-auto rounded-md border bg-background p-3 focus-visible:outline-2 focus-visible:outline-ring"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          followLatest.current = scrollHeight - scrollTop - clientHeight < 32;
        }}
      >
        {chat.isPending && <p className="text-sm text-muted-foreground">Loading messages…</p>}
        {chat.isSuccess && messages.length === 0 && (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        )}
        <ol className="space-y-3">
          {messages.map((message) => {
            const sentAt = new Date(message.sentAt);
            return (
              <li key={message.id} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold wrap-anywhere">
                    {message.username?.trim() || (message.senderId ? "Player" : "Former player")}
                  </span>
                  <time dateTime={sentAt.toISOString()} className="text-xs text-muted-foreground">
                    {sentAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </time>
                </div>
                <p className="wrap-anywhere whitespace-pre-wrap">{message.message}</p>
              </li>
            );
          })}
        </ol>
      </div>
      {chat.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">Could not load messages.</p>
          <Button className="bg-muted text-foreground" onClick={() => void chat.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <form className="flex gap-2" onSubmit={handleSend}>
        <label htmlFor={inputId} className="sr-only">Message</label>
        <Input
          id={inputId}
          className="min-w-0"
          maxLength={500}
          placeholder="Write a message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" disabled={!draft.trim() || send.isPending}>Send</Button>
      </form>
      {send.isError && <p role="alert" className="text-sm text-destructive">{send.error.message}</p>}
    </Card>
  );
}

function isAccessError(code: unknown) {
  return code === "FORBIDDEN" || code === "UNAUTHORIZED" || code === "NOT_FOUND";
}
