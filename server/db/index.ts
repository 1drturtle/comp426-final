import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as relations from "./relations";
import * as schema from "./schema";

const databaseSchema = { ...schema, ...relations };

let db: ReturnType<typeof drizzle<typeof databaseSchema>> | undefined;
export function getDb() {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("Set DATABASE_URL to connect to Postgres.");
    db = drizzle(postgres(url, { prepare: false }), { schema: databaseSchema });
  }
  return db;
}

export type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
