// A real Postgres for development, without Docker. Data lives in .data/postgres.
import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

const dir = ".data/postgres";
const isNew = !existsSync(`${dir}/PG_VERSION`);
const pg = new EmbeddedPostgres({ databaseDir: dir, user: "dev", password: "dev", port: 5433, persistent: true, onLog: () => {} });
if (isNew) await pg.initialise();
await pg.start();
if (isNew) await pg.createDatabase("cards");
console.log("Database ready on port 5433. Press Ctrl+C to stop.");
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => pg.stop().then(() => process.exit()));
setInterval(() => {}, 1 << 30);
