import { randomUUID } from "node:crypto";
import postgres from "postgres";

// Each test file gets its own copy of the empty database, so no file sees another's cards, whatever order they run in.
const url = new URL(process.env.DATABASE_URL!);
const name = `test_${randomUUID().replaceAll("-", "")}`;
const client = postgres(url.href, { max: 1 });
await client.unsafe(`create database ${name} template migrated`);
await client.end();
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.href;
