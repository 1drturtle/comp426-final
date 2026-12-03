import "server-only";

import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AVATAR_BUCKET, avatarPath } from "@/lib/blackjack/constants";
import { chatHistory, myProfile, sendMessage, tablemateProfile, tableState } from "@/server/blackjack/queries";
import { advanceRound, leaveTable, openRound, playTurn, recordBettingDecision } from "@/server/blackjack/rounds";
import { closeTable, createTable, heartbeat, joinTable, listTables, notifyTable } from "@/server/blackjack/tables";
import { getDb } from "@/server/db";
import { profiles } from "@/server/db/schema";
import { createTRPCRouter, protectedProcedure } from "./trpc";

const tableInput = z.object({ tableId: z.uuid() });
const roundInput = tableInput.extend({ roundId: z.uuid() });

export const blackjackRouter = createTRPCRouter({
  lobby: protectedProcedure.query(({ ctx }) => listTables(ctx.claims.sub)),
  state: protectedProcedure.input(tableInput).query(({ ctx, input }) => tableState(input.tableId, ctx.claims.sub)),
  heartbeat: protectedProcedure.input(tableInput)
    .mutation(({ ctx, input }) => heartbeat(input.tableId, ctx.claims.sub)),
  profile: protectedProcedure.query(({ ctx }) => myProfile(ctx.claims.sub)),
  tablemateProfile: protectedProcedure.input(tableInput.extend({ playerId: z.uuid() }))
    .query(({ ctx, input }) => tablemateProfile(input.tableId, ctx.claims.sub, input.playerId)),
  createTable: protectedProcedure.input(z.object({ name: z.string().trim().min(1).max(60) }))
    .mutation(({ ctx, input }) => createTable(ctx.claims.sub, input.name)),
  joinTable: protectedProcedure.input(tableInput).mutation(async ({ ctx, input }) => {
    const seat = await joinTable(input.tableId, ctx.claims.sub);
    await notifyTable(input.tableId);
    return seat;
  }),
  leaveTable: protectedProcedure.input(tableInput).mutation(async ({ ctx, input }) => {
    await leaveTable(input.tableId, ctx.claims.sub);
    await notifyTable(input.tableId);
  }),
  closeTable: protectedProcedure.input(tableInput).mutation(async ({ ctx, input }) => {
    await closeTable(input.tableId, ctx.claims.sub);
    await notifyTable(input.tableId);
  }),
  openRound: protectedProcedure.input(tableInput).mutation(async ({ ctx, input }) => {
    const round = await openRound(input.tableId, ctx.claims.sub);
    await notifyTable(input.tableId);
    return round;
  }),
  bet: protectedProcedure.input(roundInput.extend({ wager: z.number().int().min(2).max(100_000_000).multipleOf(2) }))
    .mutation(async ({ ctx, input }) => {
      await recordBettingDecision(input.tableId, ctx.claims.sub, input.roundId, input.wager);
      await notifyTable(input.tableId);
    }),
  pass: protectedProcedure.input(roundInput).mutation(async ({ ctx, input }) => {
    await recordBettingDecision(input.tableId, ctx.claims.sub, input.roundId, null);
    await notifyTable(input.tableId);
  }),
  play: protectedProcedure.input(roundInput.extend({
    revision: z.number().int().nonnegative(),
    action: z.enum(["hit", "stand", "double"]),
  })).mutation(async ({ ctx, input }) => {
    await playTurn(input.tableId, ctx.claims.sub, input.roundId, input.revision, input.action);
    await notifyTable(input.tableId);
  }),
  advance: protectedProcedure.input(tableInput).mutation(async ({ ctx, input }) => {
    const changed = await advanceRound(input.tableId, ctx.claims.sub);
    if (changed) await notifyTable(input.tableId);
    return { changed };
  }),
  chat: protectedProcedure.input(tableInput.extend({
    limit: z.number().int().min(1).max(100).default(30),
    beforeId: z.uuid().optional(),
    cursor: z.uuid().nullish(),
  })).query(({ ctx, input }) => chatHistory(input.tableId, ctx.claims.sub, input.limit, input.cursor ?? input.beforeId)),
  sendMessage: protectedProcedure.input(tableInput.extend({ message: z.string().trim().min(1).max(500) }))
    .mutation(async ({ ctx, input }) => {
      const sent = await sendMessage(input.tableId, ctx.claims.sub, input.message);
      await notifyTable(input.tableId);
      return sent;
    }),
  saveAvatar: protectedProcedure.mutation(async ({ ctx }) => {
    const path = avatarPath(ctx.claims.sub);
    // Verify the avatar exists in Storage before saving its path.
    const { error } = await ctx.supabase.storage.from(AVATAR_BUCKET).info(path);
    if (error) throw new TRPCError({ code: "BAD_REQUEST", message: "Upload an avatar before saving it." });
    // Link the verified avatar to the caller's profile.
    await getDb().update(profiles).set({ avatarPath: path }).where(eq(profiles.id, ctx.claims.sub));
    return { avatarPath: path };
  }),
});
