import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, () => {
    const { port } = s.address() as AddressInfo;
    s.close(() => resolve(port));
  });
});

/** Tests run against a real, throwaway Postgres with the real migrations. */
export default async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), "cards-test-"));
  const port = await freePort();
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "test", password: "test", port, persistent: true, onLog: () => {} });
  await pg.initialise();
  await pg.start();
  process.env.DATABASE_URL = `postgres://test:test@localhost:${port}/postgres`;
  await pg.createDatabase("migrated"); // own-db.ts copies it for each test file
  const client = postgres(process.env.DATABASE_URL.replace(/postgres$/, "migrated"), { onnotice: () => {} });
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  await client.end();
  return async () => {
    await pg.stop();
    await rm(dir, { recursive: true });
  };
}
