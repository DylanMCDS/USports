import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Highlight, Recap, SessionMetrics, AvatarSpec } from "@/lib/contracts";
import { HighlightSchema, RecapSchema, SessionMetricsSchema, AvatarSpecSchema } from "@/lib/contracts";
import { createClient } from "@/lib/supabase/server";

/** Resultado de la identificación (`sessions.match`, CS-035). */
export type Match = { confirmed: boolean; confidence: number; reason: string };

export type SummaryData = {
  id: string;
  /** Por qué es este jugador («Te encontramos por…»). null si la sesión no lo guardó. */
  match?: Match | null;
  metrics: SessionMetrics;
  recap: Recap;
  highlights: Highlight[];
  player: { displayName: string; playerCode: string | null; avatarSpec: AvatarSpec | null; avatarPngPath: string | null };
};

/** Sesión lista cuyo jugador no se pudo confirmar: sin números, solo el vacío honesto. */
export type UnconfirmedData = { id: string; match: Match; player: SummaryData["player"] };
export type SummaryState = { kind: "ready"; data: SummaryData } | { kind: "unconfirmed"; data: UnconfirmedData };

function parseMatch(raw: unknown): Match | null {
  const m = raw as Partial<Match> | null | undefined;
  if (!m || typeof m.confirmed !== "boolean") return null;
  return { confirmed: m.confirmed, confidence: Number(m.confidence ?? 0), reason: String(m.reason ?? "") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Public Supabase Storage URL (buckets avatars/highlights/share are public). */
export function publicUrl(bucket: "avatars" | "highlights" | "share", p: string | null | undefined): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base || !p) return null;
  return `${base}/storage/v1/object/public/${bucket}/${p.split("/").map(encodeURIComponent).join("/")}`;
}

/** Fixture «sin medir»: el relato no cita velocidad ni saltos que la sesión no midió. */
function neutralRecap(r: Recap): Recap {
  return {
    ...r,
    headline: "Tu sesión quedó registrada; estas son las cifras que sí pudimos medir.",
    bullets: r.bullets.filter((b) => !/km\/h|salt|cm|sprint/i.test(b)),
    badges: r.badges.filter((b) => !/salt|rebote|vel|sprint|rapid/i.test(`${b.id} ${b.label} ${b.emoji_free_icon}`)),
    coach_tip: "Graba con la cancha completa a la vista para que podamos medir también tu velocidad y tus saltos.",
  };
}

const FIXTURE_REASON = "Te encontramos por la playera azul #23";

async function fixture(id: string, kind: string): Promise<SummaryState | null> {
  const dir = path.join(process.cwd(), "..", "worker", "tests", "fixtures");
  try {
    const read = async (f: string) => JSON.parse(await readFile(path.join(dir, f), "utf8"));
    const player = {
      displayName: "Dylan",
      playerCode: "US-7F3K",
      avatarSpec: AvatarSpecSchema.parse(await read("avatar_spec.json")),
      avatarPngPath: null,
    };
    const unmeasured = kind === "unmeasured";
    if (kind === "unconfirmed") {
      const match = { confirmed: false, confidence: 0.31, reason: "No pudimos confirmar que eras tú" };
      return { kind: "unconfirmed", data: { id, match, player } };
    }
    return {
      kind: "ready",
      data: {
        id,
        match: { confirmed: true, confidence: 0.82, reason: FIXTURE_REASON },
        metrics: SessionMetricsSchema.parse(await read(kind === "unmeasured" ? "session_metrics_unmeasured.json" : "session_metrics.json")),
        recap: unmeasured ? neutralRecap(RecapSchema.parse(await read("recap.json"))) : RecapSchema.parse(await read("recap.json")),
        highlights: HighlightSchema.array().parse(await read("highlights.json")).filter((h) => !unmeasured || (h.kind !== "sprint" && h.kind !== "jump")),
        player,
      },
    };
  } catch {
    return null;
  }
}

/** Loads a ready session for public display. Returns null when unknown, not ready, unconfirmed or the backend is unavailable. */
export async function loadSummary(id: string, useFixture = false): Promise<SummaryData | null> {
  const st = await loadSummaryState(id, useFixture ? "1" : undefined);
  return st?.kind === "ready" ? st.data : null;
}

/** `fixture`: "1" | "unmeasured" | "unconfirmed" para las fixtures locales; sin él, la sesión real. */
export async function loadSummaryState(id: string, fixtureKind?: string): Promise<SummaryState | null> {
  if (fixtureKind) return fixture(id, fixtureKind);
  if (!UUID.test(id)) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_shared_session", { p_id: id });
    if (error || !data?.session) return null;
    const match = parseMatch(data.session.match);
    const spec0 = AvatarSpecSchema.safeParse(data.player?.avatar_spec);
    const player = {
      displayName: data.player?.display_name ?? "Jugador",
      playerCode: data.player?.player_code ?? null,
      avatarSpec: spec0.success ? spec0.data : null,
      avatarPngPath: data.player?.avatar_png_path ?? null,
    };
    if (match && !match.confirmed) return { kind: "unconfirmed", data: { id, match, player } };
    const metrics = SessionMetricsSchema.safeParse(data.session.metrics);
    const recap = RecapSchema.safeParse(data.session.recap);
    if (!metrics.success || !recap.success) return null;
    const hl = HighlightSchema.array().safeParse(
      (data.highlights ?? []).map((h: Record<string, unknown>) => ({
        kind: h.kind, start_s: h.start_s, end_s: h.end_s, clip_path: h.clip_path, reel_path: h.reel_path, caption: h.caption, score: h.score,
      })),
    );
    return { kind: "ready", data: { id, match, metrics: metrics.data, recap: recap.data, highlights: hl.success ? hl.data : [], player } };
  } catch {
    return null;
  }
}

export function fmtDuration(s: number): { value: number; unit: string } {
  return s >= 90 ? { value: Math.round(s / 60), unit: "min" } : { value: Math.round(s), unit: "s" };
}
