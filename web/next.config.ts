import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

// Una sola fuente de verdad: los headers de vercel.json también se aplican en local.
// En Vercel ya los aplica la plataforma, así que aquí se devuelve [] (evita duplicados).
const vercelConfig = JSON.parse(
  readFileSync(fileURLToPath(new URL("./vercel.json", import.meta.url)), "utf8"),
) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};

const nextConfig: NextConfig = {
  async headers() {
    return process.env.VERCEL ? [] : vercelConfig.headers;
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
