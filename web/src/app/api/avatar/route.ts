import { createHash } from "node:crypto";

import { handleAvatarPost } from "@/lib/claude/avatar-handler";
import { demoModeOn, recordedAvatarFor } from "@/lib/claude/recorded";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { bearerToken } from "@/lib/supabase/bearer";

export const maxDuration = 60;
export const runtime = "nodejs";

/** Bytes de la foto tal como llegan: multipart (`photo`) o JSON (`selfie_path` en Storage, el check-in). */
async function photoBytes(req: Request, uid: string): Promise<Uint8Array | Response | null> {
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const photo = (await req.clone().formData()).get("photo");
      return photo instanceof Blob ? new Uint8Array(await photo.arrayBuffer()) : null;
    }
    const p = ((await req.clone().json()) as { selfie_path?: unknown }).selfie_path;
    if (typeof p !== "string" || !p) return null;
    if (p.split("/")[0] !== uid || p.includes("..")) return Response.json({ error: "No tienes acceso a esa foto." }, { status: 403 });
    const { data: blob, error } = await createAdminClient().storage.from("selfies").download(p);
    return error || !blob ? null : new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

/** DEMO_MODE=1 y la foto es la del ejemplo (mismo hash): devuelve la grabación marcada `demo_data`. Si no, null. */
async function recordedResponse(req: Request): Promise<Response | null> {
  if (!demoModeOn()) return null;
  const sb = await createClient();
  const token = bearerToken(req);
  const { data } = token ? await sb.auth.getUser(token) : await sb.auth.getUser();
  const uid = data?.user?.id;
  if (!uid) return null; // el handler real responde el 401
  const bytes = await photoBytes(req, uid);
  if (bytes instanceof Response) return bytes;
  if (!bytes) return null;
  const spec = recordedAvatarFor(createHash("sha256").update(bytes).digest("hex"));
  return spec ? Response.json({ avatar_spec: spec, demo_data: true }, { status: 200 }) : null;
}

export async function POST(req: Request): Promise<Response> {
  return (await recordedResponse(req)) ?? handleAvatarPost(req);
}
