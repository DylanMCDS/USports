/**
 * Lógica de `GET /api/court/[courtId]/scene` (CS-026), sin Next ni Supabase para poder probarla con una base falsa.
 * Devuelve una URL firmada y corta del `scene.json` de la última sesión `ready` de esa cancha.
 */

/** Bucket y ruta dentro del bucket: `sessions.scene_path` guarda `worker/{player}/{session}/scene.json`. */
export interface SceneDb {
  latestReadyScenePath(courtId: string): Promise<string | null>;
  latestReadySessionId(courtId: string): Promise<string | null>;
  signedUrl(bucket: string, path: string, ttlS: number): Promise<string | null>;
}

export interface SceneResult {
  status: 200 | 400 | 404 | 502 | 504;
  body: { session_id: string | null; url: string; expires_in: number } | { error: string };
}

export const SIGNED_TTL_S = 300;
export const DEFAULT_TIMEOUT_MS = 8000;
const COURT_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout()), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/** `worker/p1/s1/scene.json` -> ["worker", "p1/s1/scene.json"] */
export function splitScenePath(scenePath: string): [string, string] | null {
  const i = scenePath.indexOf("/");
  if (i <= 0 || i === scenePath.length - 1) return null;
  return [scenePath.slice(0, i), scenePath.slice(i + 1)];
}

export async function getCourtScene(courtId: string, db: SceneDb, opts: { timeoutMs?: number } = {}): Promise<SceneResult> {
  if (!COURT_ID.test(courtId)) return { status: 400, body: { error: "cancha_invalida" } };
  try {
    return await withTimeout(
      (async (): Promise<SceneResult> => {
        const scenePath = await db.latestReadyScenePath(courtId);
        const parts = scenePath ? splitScenePath(scenePath) : null;
        if (!parts) return { status: 404, body: { error: "sin_sesion" } };
        const [bucket, path] = parts;
        const [url, sessionId] = await Promise.all([db.signedUrl(bucket, path, SIGNED_TTL_S), db.latestReadySessionId(courtId)]);
        if (!url) return { status: 502, body: { error: "sin_url_firmada" } };
        return { status: 200, body: { session_id: sessionId, url, expires_in: SIGNED_TTL_S } };
      })(),
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
  } catch (e) {
    if (e instanceof Timeout) return { status: 504, body: { error: "tiempo_agotado" } };
    return { status: 502, body: { error: "no_disponible" } };
  }
}
