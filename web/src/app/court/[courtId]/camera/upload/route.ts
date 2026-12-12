import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUploadTarget, type StationDb } from "../station-upload";

export const dynamic = "force-dynamic";

/** Base real: service role en el servidor; al navegador solo sale la URL firmada de UN tramo. */
function realDb(): StationDb {
  const sb = createAdminClient();
  return {
    courtExists: async (courtId) => {
      const { data, error } = await sb.from("courts").select("id").eq("id", courtId).maybeSingle();
      if (error) throw new Error(error.message);
      return data !== null;
    },
    signedUpload: async (path) => {
      const { data, error } = await sb.storage.from("videos").createSignedUploadUrl(path, { upsert: true });
      return error || !data ? null : { signedUrl: data.signedUrl, token: data.token };
    },
  };
}

/** `POST /court/[courtId]/camera/upload` `{ t0_ms, ext }` → `{ path, signed_url, token }`. */
export async function POST(req: Request, { params }: RouteContext<"/court/[courtId]/camera/upload">) {
  const { courtId } = await params;
  const headers = { "Cache-Control": "no-store" };
  let db: StationDb;
  try {
    db = realDb();
  } catch {
    return NextResponse.json({ error: "no_configurado" }, { status: 503, headers });
  }
  const body = await req.json().catch(() => null);
  const { status, body: out } = await createUploadTarget(courtId, body, db);
  return NextResponse.json(out, { status, headers });
}
