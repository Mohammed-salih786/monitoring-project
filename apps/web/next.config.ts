import type { NextConfig } from "next";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(resolve(process.cwd(), "../.."));

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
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
