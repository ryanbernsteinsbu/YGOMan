import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The duel engine loads its own WebAssembly file, which has to stay next to it.
  serverExternalPackages: ["ocgcore-wasm"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
