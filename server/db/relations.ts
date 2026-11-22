import { relations } from "drizzle-orm";
import { blackjackTables, tableSeats } from "./schema";

export const tableSeatsRelations = relations(tableSeats, ({ one }) => ({
  table: one(blackjackTables, {
    fields: [tableSeats.tableId],
    references: [blackjackTables.id],
  }),
}));
