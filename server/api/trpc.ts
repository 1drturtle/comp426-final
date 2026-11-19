import "server-only";
import { initTRPC, TRPCError } from "@trpc/server";
import { createClient } from "@/lib/supabase/server";

export async function createTRPCContext() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  return { supabase, claims: error ? null : data?.claims ?? null };
}

const t = initTRPC.context<typeof createTRPCContext>().create();
export const createTRPCRouter = t.router;
export const publicProcedure = t.procedure;
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.claims?.sub) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, claims: ctx.claims } });
});
