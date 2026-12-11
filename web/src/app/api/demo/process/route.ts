import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

const Corner = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
const Body = z.object({
  video_path: z.string().min(3).max(300),
  corners: z.array(Corner).length(4),
  width_m: z.number().positive().max(100).default(15),
  length_m: z.number().positive().max(100).default(14),
});

const fail = (error: string, status: number, retryable = false) => NextResponse.json({ error, retryable }, { status });

/**
 * Modo demo: crea una cancha con la calibración elegida y una sesión del jugador, y encola el análisis en el worker.
 * La calibración vive en `courts` (así la lee el worker), por eso cada demo tiene su propia cancha `demo-<uuid>`.
 */
export async function POST(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return fail("Inicia sesión para analizar tu video.", 401);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Las esquinas o el video no son válidos.", 400);
  const { video_path, corners, width_m, length_m } = parsed.data;

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    console.error("[demo/process] admin", e instanceof Error ? e.message : e);
    return fail("El servidor no está configurado. Intenta más tarde.", 500);
  }
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  const uid = auth?.user?.id;
  if (authError || !uid) return fail("Tu sesión expiró. Recarga la página.", 401);
  // el jugador solo puede analizar videos de su propia carpeta
  if (!video_path.startsWith(`${uid}/`) || video_path.includes("..")) return fail("Ese video no es tuyo.", 403);

  const courtId = `demo-${randomUUID()}`;
  const court = await admin.from("courts").insert({ id: courtId, name: "Cancha de demo", calibration: { corners, width_m, length_m } });
  if (court.error) {
    console.error("[demo/process] court", court.error.message);
    return fail("No pudimos guardar la calibración. Intenta de nuevo.", 502, true);
  }
  const session = await admin
    .from("sessions")
    .insert({ player_id: uid, court_id: courtId, status: "processing", stage: "download", progress: 0, video_path })
    .select("id")
    .single();
  if (session.error || !session.data) {
    console.error("[demo/process] session", session.error?.message);
    return fail("No pudimos crear tu sesión. Intenta de nuevo.", 502, true);
  }
  const sessionId = session.data.id as string;

  try {
    const res = await fetch(`${env.workerUrl().replace(/\/$/, "")}/sessions/${sessionId}/process`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.workerToken()}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok && res.status !== 409) throw new Error(`worker ${res.status}`); // 409: ya hay un job para esta sesión
  } catch (e) {
    console.error("[demo/process] worker", e instanceof Error ? e.message : e);
    await admin.from("sessions").update({ status: "failed", error: "No pudimos contactar al servicio de análisis." }).eq("id", sessionId);
    return fail("No pudimos contactar al servicio de análisis. Intenta de nuevo.", 502, true);
  }
  return NextResponse.json({ session_id: sessionId }, { status: 202 });
}
