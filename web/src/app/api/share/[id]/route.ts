import { readFile } from "node:fs/promises";
import path from "node:path";
import { resvg } from "@/components/summary/resvg";
import satori from "satori";
import { createElement } from "react";
import { loadSummary, publicUrl } from "@/components/summary/data";
import { heatPng } from "@/components/summary/heatPng";
import { ShareCard } from "@/components/summary/ShareCard";

export const runtime = "nodejs";
export const maxDuration = 60;

const FONT_FILES = { display: "BigShouldersDisplay-var.woff2", body: "Manrope-var.woff2" } as const;
const fontCache = new Map<string, ArrayBuffer>();

/** Fonts from web/public/fonts (satori reads woff2 fine); on serverless the file may not be traced, so fall back to the site's own static URL. */
async function font(file: string, origin: string): Promise<ArrayBuffer> {
  const hit = fontCache.get(file);
  if (hit) return hit;
  let buf: Buffer | ArrayBuffer;
  try {
    buf = await readFile(path.join(process.cwd(), "public", "fonts", file));
  } catch {
    const res = await fetch(`${origin}/fonts/${file}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`font ${file}`);
    buf = await res.arrayBuffer();
  }
  const ab = buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  fontCache.set(file, ab);
  return ab;
}

async function avatarDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return `data:${res.headers.get("content-type") ?? "image/png"};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "square" ? "square" : "story";
  const data = await loadSummary(id, url.searchParams.get("fixture") === "1");
  if (!data) return Response.json({ error: "Sesión no encontrada" }, { status: 404 });

  try {
    const [disp, bod, avatar] = await Promise.all([
      font(FONT_FILES.display, url.origin),
      font(FONT_FILES.body, url.origin),
      avatarDataUri(publicUrl("avatars", data.player.avatarPngPath)),
    ]);
    const m = data.metrics;
    const height = format === "story" ? 1920 : 1080;
    const svg = await satori(
      createElement(ShareCard as never, {
        format,
        title: data.recap.title,
        name: data.player.displayName,
        avatar,
        heat: heatPng(m.heatmap.values, format === "story" ? 940 : 800),
        stats: { distanceKm: (m.distance_m / 1000).toFixed(1), topSpeed: m.top_speed_kmh.toFixed(1), jumps: String(m.jumps) },
      }) as never,
      {
        width: 1080,
        height,
        fonts: [
          { name: "Big Shoulders", data: disp, weight: 800, style: "normal" },
          { name: "Manrope", data: bod, weight: 400, style: "normal" },
          { name: "Manrope", data: bod, weight: 700, style: "normal" },
        ],
      },
    );
    const png = new (resvg())(svg, { fitTo: { mode: "width", value: 1080 } }).render().asPng();
    return new Response(new Uint8Array(png), {
      headers: { "content-type": "image/png", "cache-control": "public, max-age=3600, s-maxage=86400" },
    });
  } catch (e) {
    console.error("share card failed", e);
    return Response.json({ error: "No pudimos generar la imagen" }, { status: 500 });
  }
}
