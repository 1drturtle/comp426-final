import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "./client";

/** Subscribe to a configured channel and return a function that releases it. */
export function subscribeToChannel(configure: (channel: RealtimeChannel) => RealtimeChannel, name: string, options?: Parameters<ReturnType<typeof createClient>["channel"]>[1]) {
  const supabase = createClient();
  const channel = configure(supabase.channel(name, options)).subscribe();
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    void supabase.realtime.setAuth(session?.access_token);
  });
  return () => {
    subscription.unsubscribe();
    void supabase.removeChannel(channel);
  };
}
