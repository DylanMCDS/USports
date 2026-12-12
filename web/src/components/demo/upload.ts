import type { SupabaseClient } from "@supabase/supabase-js";
import { StepError } from "@/components/checkin/api";

// Límite global de Storage en el plan Free de Supabase (gana sobre el del bucket, que es 500 MB).
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const OK_EXT = /\.(mp4|mov)$/i;
const OK_TYPE = new Set(["video/mp4", "video/quicktime"]);

/** Valida tipo (mp4/mov) y tamaño (≤ 50 MB) antes de subir; devuelve el mensaje de error o null. */
export function videoProblem(file: { name: string; type: string; size: number }): string | null {
  if (!OK_EXT.test(file.name) && !OK_TYPE.has(file.type)) return "Sube un video en formato MP4 o MOV.";
  if (file.size > MAX_VIDEO_BYTES) return "El video pesa más de 50 MB. Recórtalo o comprímelo.";
  if (file.size === 0) return "El archivo está vacío. Elige otro video.";
  return null;
}

const CHUNK = 6 * 1024 * 1024; // Supabase exige tramos de 6 MB en la subida resumible

type Net = { url: string; anonKey: string };
type Res = { status: number; headers: (name: string) => string | null };

function client(sb: SupabaseClient): Net {
  const c = sb as unknown as { supabaseUrl: string; supabaseKey: string };
  return { url: c.supabaseUrl.replace(/\/$/, ""), anonKey: c.supabaseKey };
}

/** Una petición XHR (con avance de subida opcional). Rechaza con StepError solo ante fallos de red. */
function xhr(method: string, url: string, headers: Record<string, string>, body: Blob | null, onSent?: (loaded: number) => void): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open(method, url);
    for (const [k, v] of Object.entries(headers)) req.setRequestHeader(k, v);
    if (onSent) req.upload.onprogress = (ev) => ev.lengthComputable && onSent(ev.loaded);
    req.onload = () => resolve({ status: req.status, headers: (n) => req.getResponseHeader(n) });
    req.onerror = () => reject(new StepError("Se cortó la conexión al subir el video."));
    req.ontimeout = () => reject(new StepError("La subida del video tardó demasiado."));
    req.timeout = 5 * 60 * 1000;
    req.send(body);
  });
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));

/**
 * Subida RESUMIBLE (protocolo TUS de Supabase Storage) directa del navegador, en tramos de 6 MB y con avance.
 * Si un tramo falla por red, consulta el offset con HEAD y continúa desde ahí (hasta `retries` veces por corte).
 * El video nunca pasa por una ruta de Next (límite de 4.5 MB en Vercel).
 */
export async function uploadVideo(sb: SupabaseClient, uid: string, file: File, onProgress: (pct: number) => void, retries = 4): Promise<string> {
  const ext = /\.mov$/i.test(file.name) ? "mov" : "mp4";
  const path = `${uid}/demo-${Date.now()}.${ext}`;
  const contentType = file.type || (ext === "mov" ? "video/quicktime" : "video/mp4");
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new StepError("Tu sesión expiró. Recarga la página.", false);
  const { url, anonKey } = client(sb);
  const base = { authorization: `Bearer ${token}`, apikey: anonKey, "tus-resumable": "1.0.0" };

  const created = await xhr(
    "POST",
    `${url}/storage/v1/upload/resumable`,
    {
      ...base,
      "upload-length": String(file.size),
      "upload-metadata": `bucketName ${b64("videos")},objectName ${b64(path)},contentType ${b64(contentType)},cacheControl ${b64("3600")}`,
      "x-upsert": "true",
    },
    null,
  );
  if (created.status === 413) throw new StepError("El video pesa demasiado para subirlo. Recórtalo o comprímelo por debajo de 50 MB.", false);
  const location = created.headers("location");
  if (created.status !== 201 || !location) throw new StepError("No pudimos preparar la subida del video. Intenta de nuevo.", created.status >= 500);
  const target = new URL(location, `${url}/`).toString();

  let offset = 0;
  let failures = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + CHUNK);
    try {
      const res = await xhr(
        "PATCH",
        target,
        { ...base, "upload-offset": String(offset), "content-type": "application/offset+octet-stream" },
        file.slice(offset, end),
        (loaded) => onProgress(Math.min(99, Math.round(((offset + loaded) / file.size) * 100))),
      );
      if (res.status === 413) throw new StepError("El video pesa demasiado para subirlo. Recórtalo o comprímelo por debajo de 50 MB.", false);
      if (res.status < 200 || res.status >= 300) throw new StepError("No pudimos subir tu video. Intenta de nuevo.", res.status >= 500);
      const next = Number(res.headers("upload-offset"));
      offset = Number.isFinite(next) && next > offset ? next : end;
      failures = 0;
    } catch (e) {
      if (!(e instanceof StepError) || !e.retryable || ++failures > retries) throw e;
      // se reanuda: el servidor dice hasta dónde llegó
      const head = await xhr("HEAD", target, base, null).catch(() => null);
      const have = Number(head?.headers("upload-offset"));
      if (Number.isFinite(have) && have >= 0) offset = have;
    }
  }
  onProgress(100);
  return path;
}
