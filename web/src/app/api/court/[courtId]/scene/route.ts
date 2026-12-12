import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCourtScene, type SceneDb } from "./lookup";

export const dynamic = "force-dynamic";

/** Base real: service role en el servidor; la URL firmada es lo único que sale al navegador. */
function realDb(): SceneDb {
  const sb = createAdminClient();
  const latest = async (courtId: string) => {
    const { data, error } = await sb
      .from("sessions")
      .select("id, scene_path")
      .eq("court_id", courtId)
      .eq("status", "ready")
      .not("scene_path", "is", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as { id: string; scene_path: string } | null;
  };
  return {
    latestReadyScenePath: async (courtId) => (await latest(courtId))?.scene_path ?? null,
    latestReadySessionId: async (courtId) => (await latest(courtId))?.id ?? null,
    signedUrl: async (bucket, path, ttlS) => {
      const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, ttlS);
      return error ? null : (data?.signedUrl ?? null);
    },
  };
}

/** `GET /api/court/[courtId]/scene`: URL firmada del `scene.json` de la última sesión `ready` de la cancha. */
export async function GET(_req: Request, { params }: RouteContext<"/api/court/[courtId]/scene">) {
  const { courtId } = await params;
  let db: SceneDb;
  try {
    db = realDb();
  } catch {
    return NextResponse.json({ error: "no_configurado" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const { status, body } = await getCourtScene(courtId, db);
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
