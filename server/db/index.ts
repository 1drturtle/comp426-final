import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

let db: ReturnType<typeof drizzle<typeof schema>> | undefined;
export function getDb() {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("Set DATABASE_URL to connect to Postgres.");
    db = drizzle(postgres(url, { prepare: false }), { schema });
  }
  return db;
}
