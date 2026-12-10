import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { getEnv } from "@/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  libsqlClient?: Client;
};

/**
 * Create or reuse the singleton libSQL client.
 * Local dev uses `file:./local.db`; production uses Turso without external Redis.
 */
export function getLibsqlClient(): Client {
  if (!globalForDb.libsqlClient) {
    const env = getEnv();
    globalForDb.libsqlClient = createClient({
      url: env.DATABASE_URL,
      ...(env.DATABASE_AUTH_TOKEN ? { authToken: env.DATABASE_AUTH_TOKEN } : {}),
    });
  }
  return globalForDb.libsqlClient;
}

export const db = drizzle(getLibsqlClient(), { schema });
export type Database = typeof db;
