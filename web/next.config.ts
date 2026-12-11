import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

// Una sola fuente de verdad: los headers de vercel.json también se aplican en local.
const vercelConfig = JSON.parse(readFileSync("./vercel.json", "utf8")) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};

const nextConfig: NextConfig = {
  async headers() {
    return vercelConfig.headers;
  },
  /* config options here */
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
