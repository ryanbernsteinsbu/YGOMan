import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src") } },
  test: { globalSetup: "tests/setup.ts", setupFiles: "tests/own-db.ts", include: ["tests/**/*.test.ts"] },
});
