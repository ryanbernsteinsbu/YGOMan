import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Card art is already small and cached on our server.
      "@next/next/no-img-element": "off",
    },
  },
  {
    // Everything outside src/games must stay unaware of which games exist.
    files: ["src/**"],
    ignores: ["src/games/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/games/*", "!**/games/types"], message: "Use @/games. Only a game's own folder may know that game." }] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
