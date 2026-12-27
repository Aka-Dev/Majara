import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema.js";

export type AppDatabase = NeonHttpDatabase<typeof schema>;

let cachedDb: AppDatabase | undefined;
let cachedUrl: string | undefined;

/**
 * Returns a lazy-initialized Drizzle ORM client backed by Neon serverless HTTP.
 * Safe to import during Next.js build without DATABASE_URL set at module load time.
 */
export function getDb(): AppDatabase {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      "Missing DATABASE_URL in environment. Add your Neon Postgres connection string to .env.",
    );
  }

  if (!cachedDb || cachedUrl !== url) {
    const sql = neon(url);
    cachedDb = drizzle(sql, { schema });
    cachedUrl = url;
  }

  return cachedDb;
}
