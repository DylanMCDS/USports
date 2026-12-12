/**
 * CS-055: lógica de `POST /court/[courtId]/camera/upload`, sin Next ni Supabase para poder probarla con una base falsa.
 * Da una URL firmada de subida para UN tramo de la estación de respaldo. Si la cancha no existe, la rechaza.
 * El tramo cae en `videos/courts/{courtId}/station/{t0_ms}.{ext}` (bucket privado), de donde lo lee el worker.
 */

export interface StationDb {
  courtExists(courtId: string): Promise<boolean>;
  signedUpload(path: string): Promise<{ signedUrl: string; token: string } | null>;
}

export type UploadTargetResult =
  | { status: 200; body: { path: string; signed_url: string; token: string } }
  | { status: 400 | 404 | 502 | 504; body: { error: string } };

export const COURT_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
export const EXTENSIONS = ["webm", "mp4"] as const;
/** t0 aceptado: ±1 h del reloj del servidor (un celular con la hora mal no escribe rutas absurdas). */
export const MAX_SKEW_MS = 3_600_000;
export const DEFAULT_TIMEOUT_MS = 8000;

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

export const segmentPath = (courtId: string, t0Ms: number, ext: string) => `courts/${courtId}/station/${t0Ms}.${ext}`;

export async function createUploadTarget(
  courtId: string,
  body: unknown,
  db: StationDb,
  opts: { now?: () => number; timeoutMs?: number } = {},
): Promise<UploadTargetResult> {
  if (!COURT_ID.test(courtId)) return { status: 400, body: { error: "cancha_invalida" } };
  const { t0_ms: t0, ext } = (body && typeof body === "object" ? body : {}) as { t0_ms?: unknown; ext?: unknown };
  const now = (opts.now ?? Date.now)();
  if (typeof t0 !== "number" || !Number.isSafeInteger(t0) || Math.abs(t0 - now) > MAX_SKEW_MS) {
    return { status: 400, body: { error: "tramo_invalido" } };
  }
  if (typeof ext !== "string" || !(EXTENSIONS as readonly string[]).includes(ext)) {
    return { status: 400, body: { error: "tramo_invalido" } };
  }
  try {
    return await withTimeout(
      (async (): Promise<UploadTargetResult> => {
        if (!(await db.courtExists(courtId))) return { status: 404, body: { error: "cancha_desconocida" } };
        const path = segmentPath(courtId, t0, ext);
        const target = await db.signedUpload(path);
        if (!target) return { status: 502, body: { error: "sin_url_firmada" } };
        return { status: 200, body: { path, signed_url: target.signedUrl, token: target.token } };
      })(),
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  } catch (e) {
    if (e instanceof Timeout) return { status: 504, body: { error: "tiempo_agotado" } };
    return { status: 502, body: { error: "no_disponible" } };
  }
}
