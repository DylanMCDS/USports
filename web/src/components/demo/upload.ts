import type { SupabaseClient } from "@supabase/supabase-js";
import { StepError } from "@/components/checkin/api";

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const OK_EXT = /\.(mp4|mov)$/i;
const OK_TYPE = new Set(["video/mp4", "video/quicktime"]);

/** Valida tipo (mp4/mov) y tamaño (≤ 500 MB) antes de subir; devuelve el mensaje de error o null. */
export function videoProblem(file: { name: string; type: string; size: number }): string | null {
  if (!OK_EXT.test(file.name) && !OK_TYPE.has(file.type)) return "Sube un video en formato MP4 o MOV.";
  if (file.size > MAX_VIDEO_BYTES) return "El video pesa más de 500 MB. Recórtalo o elige otro.";
  if (file.size === 0) return "El archivo está vacío. Elige otro video.";
  return null;
}

/**
 * Subida directa del navegador a Storage con URL firmada y barra de avance (XHR).
 * Reintenta tramos de red caídos hasta `retries` veces; el video nunca pasa por una ruta de Next (límite de 4.5 MB).
 */
export async function uploadVideo(sb: SupabaseClient, uid: string, file: File, onProgress: (pct: number) => void, retries = 2): Promise<string> {
  const ext = /\.mov$/i.test(file.name) ? "mov" : "mp4";
  const path = `${uid}/demo-${Date.now()}.${ext}`;
  const { data, error } = await sb.storage.from("videos").createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new StepError("No pudimos preparar la subida del video. Intenta de nuevo.");
  const contentType = file.type || (ext === "mov" ? "video/quicktime" : "video/mp4");
  for (let attempt = 0; ; attempt++) {
    try {
      await put(data.signedUrl, file, contentType, onProgress);
      return path;
    } catch (e) {
      if (attempt >= retries || !(e instanceof StepError) || !e.retryable) throw e;
    }
  }
}

function put(url: string, file: File, contentType: string, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else reject(new StepError("No pudimos subir tu video. Intenta de nuevo.", xhr.status >= 500));
    };
    xhr.onerror = () => reject(new StepError("Se cortó la conexión al subir el video. Reintentando…"));
    xhr.ontimeout = () => reject(new StepError("La subida del video tardó demasiado."));
    xhr.timeout = 20 * 60 * 1000;
    const form = new FormData();
    form.append("cacheControl", "3600");
    form.append("", new Blob([file], { type: contentType }));
    xhr.send(form);
  });
}
