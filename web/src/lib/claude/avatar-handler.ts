import sharp from "sharp";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { bearerToken } from "@/lib/supabase/bearer";
import { analyzeAvatar, type ImageMediaType } from "./avatar";
import { Anthropic, createClaudeClient } from "./client";

export const MAX_UPLOAD_BYTES = 4.5 * 1024 * 1024; // tope de body en Vercel
export const MAX_SELFIE_BYTES = 10 * 1024 * 1024; // límite del bucket
export const MAX_EDGE = 1568;

const json = (body: unknown, status: number) => Response.json(body, { status });

function sniff(bytes: Uint8Array): ImageMediaType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  return null;
}

/** POST /api/avatar. Redimensiona en el servidor a <= 1568 px (JPEG q85, respeta EXIF) antes de enviar a Claude. */
export async function handleAvatarPost(req: Request): Promise<Response> {
  const supabase = await createClient();
  const token = bearerToken(req); // Safari sin cookies: la sesión llega en el encabezado
  const { data } = token ? await supabase.auth.getUser(token) : await supabase.auth.getUser();
  const uid = data?.user?.id;
  if (!uid) return json({ error: "Inicia sesión para crear tu avatar." }, 401);

  let bytes: Uint8Array;
  let limit = MAX_UPLOAD_BYTES;
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const declared = Number(req.headers.get("content-length") ?? 0);
      if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return json({ error: "La foto pesa demasiado." }, 413);
      const photo = (await req.formData()).get("photo");
      if (!(photo instanceof Blob)) return json({ error: "Falta la foto." }, 400);
      if (photo.size > MAX_UPLOAD_BYTES) return json({ error: "La foto pesa demasiado." }, 413);
      bytes = new Uint8Array(await photo.arrayBuffer());
    } else {
      const body = (await req.json()) as { selfie_path?: unknown };
      const p = body.selfie_path;
      if (typeof p !== "string" || !p) return json({ error: "Falta la foto." }, 400);
      if (p.split("/")[0] !== uid || p.includes("..")) return json({ error: "No tienes acceso a esa foto." }, 403);
      limit = MAX_SELFIE_BYTES;
      const { data: blob, error } = await createAdminClient().storage.from("selfies").download(p);
      if (error || !blob) return json({ error: "No encontramos esa foto." }, 404);
      if (blob.size > MAX_SELFIE_BYTES) return json({ error: "La foto pesa demasiado." }, 413);
      bytes = new Uint8Array(await blob.arrayBuffer());
    }
  } catch {
    return json({ error: "Solicitud no válida." }, 400);
  }

  if (bytes.byteLength > limit) return json({ error: "La foto pesa demasiado." }, 413);
  if (!sniff(bytes)) return json({ error: "Usa una foto JPG, PNG o WebP." }, 415);

  let resized: Buffer;
  try {
    resized = await sharp(bytes).rotate().resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return json({ error: "No pudimos leer esa imagen. Prueba con otra foto.", retryable: false }, 415);
  }

  try {
    const result = await analyzeAvatar(createClaudeClient(), {
      base64: resized.toString("base64"),
      mediaType: "image/jpeg",
    });
    switch (result.kind) {
      case "ok":
        return json({ avatar_spec: result.spec }, 200);
      case "no_full_body":
        return json(
          { error: "No te vemos de cuerpo entero. Toma otra foto de pies a cabeza, con buena luz.", retryable: false },
          422,
        );
      default:
        return json({ error: "No pudimos leer tu atuendo. Intenta de nuevo.", retryable: true }, 502);
    }
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return json({ error: "Estamos con mucha demanda. Intenta en unos segundos.", retryable: true }, 429);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      return json({ error: "Se agotó el tiempo de espera. Intenta de nuevo.", retryable: true }, 504);
    }
    if (err instanceof Anthropic.APIError) {
      return json({ error: "El servicio de avatares falló. Intenta de nuevo.", retryable: true }, 502);
    }
    console.error("[api/avatar]", err);
    return json({ error: "Error del servidor al crear tu avatar. Intenta de nuevo.", retryable: false }, 500);
  }
}
