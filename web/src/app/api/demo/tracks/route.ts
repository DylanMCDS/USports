import { NextResponse } from "next/server";
import { TracksSchema } from "@/lib/contracts";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 30;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Vista previa del tracking en la pantalla de proceso: solo el dueño de la sesión recibe su tracks.json (bucket privado). */
export async function GET(req: Request) {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const sessionId = new URL(req.url).searchParams.get("session_id") ?? "";
  if (!token || !/^[0-9a-f-]{36}$/i.test(sessionId)) return fail("Solicitud no válida.", 400);
  try {
    const admin = createAdminClient();
    const { data: auth } = await admin.auth.getUser(token);
    const uid = auth?.user?.id;
    if (!uid) return fail("Tu sesión expiró.", 401);
    const { data: session } = await admin.from("sessions").select("player_id, tracks_path").eq("id", sessionId).maybeSingle();
    // misma respuesta para «no existe» y «no es tuya»
    if (!session || session.player_id !== uid || !session.tracks_path) return fail("Aún no hay vista previa.", 404);
    const file = await admin.storage.from("worker").download(session.tracks_path as string);
    if (file.error || !file.data) return fail("No pudimos leer el seguimiento.", 502);
    return NextResponse.json({ tracks: TracksSchema.parse(JSON.parse(await file.data.text())) });
  } catch (e) {
    console.error("[demo/tracks]", e instanceof Error ? e.message : e);
    return fail("No pudimos leer el seguimiento.", 500);
  }
}
