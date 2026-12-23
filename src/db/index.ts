import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connect = () =>
  drizzle(postgres(process.env.DATABASE_URL ?? "postgres://dev:dev@localhost:5433/cards", { onnotice: () => {} }), {
    schema,
    casing: "snake_case",
  });

// Next's dev server reloads this file on every edit; reuse the pool.
const store = globalThis as { db?: ReturnType<typeof connect> };
export const db = (store.db ??= connect());
export type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
