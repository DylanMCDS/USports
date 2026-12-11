import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { analyzeAvatar, type ImageMediaType } from "./avatar";
import { Anthropic, createClaudeClient } from "./client";

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const json = (body: unknown, status: number) => Response.json(body, { status });

function sniff(bytes: Uint8Array): ImageMediaType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  return null;
}

/**
 * POST /api/avatar. NO redimensiona: el cliente debe enviar la imagen ya <= 1568 px
 * (usar `resizeImage` de resize-client.ts); aquí solo se limita el tamaño a 4 MB.
 */
export async function handleAvatarPost(req: Request): Promise<Response> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const uid = data?.user?.id;
  if (!uid) return json({ error: "Inicia sesión para crear tu avatar." }, 401);

  let bytes: Uint8Array;
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const photo = (await req.formData()).get("photo");
      if (!(photo instanceof Blob)) return json({ error: "Falta la foto." }, 400);
      bytes = new Uint8Array(await photo.arrayBuffer());
    } else {
      const body = (await req.json()) as { selfie_path?: unknown };
      const p = body.selfie_path;
      if (typeof p !== "string" || !p) return json({ error: "Falta la foto." }, 400);
      if (p.split("/")[0] !== uid || p.includes("..")) return json({ error: "No tienes acceso a esa foto." }, 403);
      const { data: blob, error } = await createAdminClient().storage.from("selfies").download(p);
      if (error || !blob) return json({ error: "No encontramos esa foto." }, 404);
      bytes = new Uint8Array(await blob.arrayBuffer());
    }
  } catch {
    return json({ error: "Solicitud no válida." }, 400);
  }

  if (bytes.byteLength > MAX_PHOTO_BYTES) return json({ error: "La foto pesa más de 4 MB." }, 413);
  const mediaType = sniff(bytes);
  if (!mediaType) return json({ error: "Usa una foto JPG, PNG o WebP." }, 415);

  try {
    const result = await analyzeAvatar(createClaudeClient(), {
      base64: Buffer.from(bytes).toString("base64"),
      mediaType,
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
    throw err;
  }
}
