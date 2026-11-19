import { sql } from "drizzle-orm";
import { pgPolicy, pgSchema, pgTable, text, uuid } from "drizzle-orm/pg-core";

// Supabase owns auth.users; only its primary key is referenced by this schema.
const authUsers = pgSchema("auth").table("users", { id: uuid("id").primaryKey() });

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
  username: text("username"),
  email: text("email"),
}, (table) => [
  pgPolicy("Users can read their own profile", {
    for: "select",
    to: "authenticated",
    using: sql`(select auth.uid()) = ${table.id}`,
  }),
]).enableRLS();
