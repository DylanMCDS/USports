import { createRequire } from "node:module";
import path from "node:path";
import type { Resvg } from "@resvg/resvg-js";

/**
 * @resvg/resvg-js ships a native addon that the bundler cannot place in a chunk.
 * Load it with a runtime require so it stays external without touching next.config.ts.
 * (Vercel: add `serverExternalPackages: ["@resvg/resvg-js"]` to next.config.ts so the addon is traced into the function.)
 */
export function resvg(): typeof Resvg {
  const req = createRequire(path.join(process.cwd(), "package.json"));
  return (req("@resvg/resvg-js") as { Resvg: typeof Resvg }).Resvg;
}
