import { blackjackRouter } from "./blackjack";
import { createTRPCRouter, publicProcedure } from "./trpc";

export const appRouter = createTRPCRouter({
  blackjack: blackjackRouter,
  health: publicProcedure.query(() => ({ status: "ok" as const })),
});
export type AppRouter = typeof appRouter;
