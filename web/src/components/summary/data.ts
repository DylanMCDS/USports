import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Highlight, Recap, SessionMetrics, AvatarSpec } from "@/lib/contracts";
import { HighlightSchema, RecapSchema, SessionMetricsSchema, AvatarSpecSchema } from "@/lib/contracts";
import { createClient } from "@/lib/supabase/server";

export type SummaryData = {
  id: string;
  metrics: SessionMetrics;
  recap: Recap;
  highlights: Highlight[];
  player: { displayName: string; playerCode: string | null; avatarSpec: AvatarSpec | null; avatarPngPath: string | null };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Public Supabase Storage URL (buckets avatars/highlights/share are public). */
export function publicUrl(bucket: "avatars" | "highlights" | "share", p: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base || !p) return null;
  return `${base}/storage/v1/object/public/${bucket}/${p.split("/").map(encodeURIComponent).join("/")}`;
}

async function fixture(id: string): Promise<SummaryData | null> {
  const dir = path.join(process.cwd(), "..", "worker", "tests", "fixtures");
  try {
    const read = async (f: string) => JSON.parse(await readFile(path.join(dir, f), "utf8"));
    return {
      id,
      metrics: SessionMetricsSchema.parse(await read("session_metrics.json")),
      recap: RecapSchema.parse(await read("recap.json")),
      highlights: HighlightSchema.array().parse(await read("highlights.json")),
      player: {
        displayName: "Dylan",
        playerCode: "US-7F3K",
        avatarSpec: AvatarSpecSchema.parse(await read("avatar_spec.json")),
        avatarPngPath: null,
      },
    };
  } catch {
    return null;
  }
}

/** Loads a ready session for public display. Returns null when unknown, not ready, or the backend is unavailable. */
export async function loadSummary(id: string, useFixture = false): Promise<SummaryData | null> {
  if (useFixture) return fixture(id);
  if (!UUID.test(id)) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_shared_session", { p_id: id });
    if (error || !data?.session) return null;
    const metrics = SessionMetricsSchema.safeParse(data.session.metrics);
    const recap = RecapSchema.safeParse(data.session.recap);
    if (!metrics.success || !recap.success) return null;
    const hl = HighlightSchema.array().safeParse(
      (data.highlights ?? []).map((h: Record<string, unknown>) => ({
        kind: h.kind, start_s: h.start_s, end_s: h.end_s, clip_path: h.clip_path, reel_path: h.reel_path, caption: h.caption, score: h.score,
      })),
    );
    const spec = AvatarSpecSchema.safeParse(data.player?.avatar_spec);
    return {
      id,
      metrics: metrics.data,
      recap: recap.data,
      highlights: hl.success ? hl.data : [],
      player: {
        displayName: data.player?.display_name ?? "Jugador",
        playerCode: data.player?.player_code ?? null,
        avatarSpec: spec.success ? spec.data : null,
        avatarPngPath: data.player?.avatar_png_path ?? null,
      },
    };
  } catch {
    return null;
  }
}

export function fmtDuration(s: number): { value: number; unit: string } {
  return s >= 90 ? { value: Math.round(s / 60), unit: "min" } : { value: Math.round(s), unit: "s" };
}
