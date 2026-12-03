"use client";

import { useEffect } from "react";
import { subscribeToChannel } from "@/lib/supabase/realtime";
import { trpc } from "@/lib/trpc/client";
import { SEAT_HEARTBEAT_MS, tableTopic } from "./constants";

export function useLiveTable(tableId: string) {
  const utils = trpc.useUtils();
  const state = trpc.blackjack.state.useQuery({ tableId }, { refetchInterval: 5_000 });
  const { mutate: heartbeat } = trpc.blackjack.heartbeat.useMutation();
  const { mutate: advance } = trpc.blackjack.advance.useMutation({
    onSuccess: () => utils.blackjack.state.invalidate({ tableId }),
  });

  useEffect(() => {
    function renewSeat() {
      heartbeat({ tableId });
    }

    renewSeat();
    const interval = window.setInterval(renewSeat, SEAT_HEARTBEAT_MS);
    window.addEventListener("online", renewSeat);
    window.addEventListener("focus", renewSeat);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", renewSeat);
      window.removeEventListener("focus", renewSeat);
    };
  }, [heartbeat, tableId]);

  useEffect(() => {
    function refresh() {
      void utils.blackjack.state.invalidate({ tableId });
      void utils.blackjack.chat.invalidate({ tableId });
      void utils.blackjack.profile.invalidate();
      void utils.blackjack.tablemateProfile.invalidate({ tableId });
    }

    const unsubscribe = subscribeToChannel(
      (channel) => channel.on("broadcast", { event: "table_changed" }, refresh),
      tableTopic(tableId),
      { config: { private: true } },
    );
    // Broadcast is an optimization. Periodic reads also recover from missed events.
    const fallback = window.setInterval(() => {
      void utils.blackjack.chat.invalidate({ tableId });
      void utils.blackjack.profile.invalidate();
      void utils.blackjack.tablemateProfile.invalidate({ tableId });
    }, 10_000);
    return () => {
      unsubscribe();
      window.clearInterval(fallback);
    };
  }, [tableId, utils]);

  const deadline = state.data?.round?.phase === "settled" ? null : state.data?.round?.deadlineAt;
  const serverTime = state.data?.serverTime;
  useEffect(() => {
    if (!deadline || serverTime === undefined) return;
    const delay = Math.max(0, new Date(deadline).getTime() - serverTime);
    const timer = window.setTimeout(() => advance({ tableId }), delay);
    return () => window.clearTimeout(timer);
  }, [advance, deadline, serverTime, tableId]);

  return state;
}
