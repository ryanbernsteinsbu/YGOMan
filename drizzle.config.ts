import { defineConfig } from "drizzle-kit";
import { databaseUrl } from "./src/db/url";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? databaseUrl },
});
