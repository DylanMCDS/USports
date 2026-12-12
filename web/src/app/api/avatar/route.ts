import { createHash } from "node:crypto";

import { handleAvatarPost } from "@/lib/claude/avatar-handler";
import { demoModeOn, recordedAvatarFor } from "@/lib/claude/recorded";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;
export const runtime = "nodejs";

/** DEMO_MODE=1 y la foto es la del ejemplo (mismo hash): devuelve la grabación marcada `demo_data`. Si no, null. */
async function recordedResponse(req: Request): Promise<Response | null> {
  if (!demoModeOn() || !(req.headers.get("content-type") ?? "").includes("multipart/form-data")) return null;
  let photo: FormDataEntryValue | null;
  try {
    photo = (await req.clone().formData()).get("photo");
  } catch {
    return null;
  }
  if (!(photo instanceof Blob)) return null;
  const hash = createHash("sha256").update(new Uint8Array(await photo.arrayBuffer())).digest("hex");
  const spec = recordedAvatarFor(hash);
  if (!spec) return null;
  const { data } = await (await createClient()).auth.getUser();
  if (!data?.user?.id) return Response.json({ error: "Inicia sesión para crear tu avatar." }, { status: 401 });
  return Response.json({ avatar_spec: spec, demo_data: true }, { status: 200 });
}

export async function POST(req: Request): Promise<Response> {
  return (await recordedResponse(req)) ?? handleAvatarPost(req);
}
