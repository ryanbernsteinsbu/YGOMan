import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { databaseUrl } from "./url";

// Next's dev server reloads this file on every edit, so the connections are kept. The client isn't:
// it remembers each table's columns, and every query on a table with a new column would fail.
const store = globalThis as { connections?: ReturnType<typeof postgres> };
store.connections ??= postgres(databaseUrl, {
  onnotice: () => {},
  idle_timeout: 20, // seconds; a hosted database can only sleep once nobody holds a connection
  prepare: !databaseUrl.includes("-pooler."), // Neon's pooler hands each query to any connection
});

export const db = drizzle(store.connections, { schema, casing: "snake_case" });
export type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
