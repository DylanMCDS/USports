import type { SupabaseClient } from "@supabase/supabase-js";
import { AvatarSpecSchema, type AvatarSpec } from "@/lib/contracts";
import { createClient, ensureAnonymousSession } from "@/lib/supabase/client";

/** Error de un paso del check-in: `retryable` decide si basta reintentar o conviene otra foto. */
export class StepError extends Error {
  constructor(
    message: string,
    public retryable = true,
  ) {
    super(message);
    this.name = "StepError";
  }
}

export const TIMEOUT_MS = 15_000;
export const AVATAR_TIMEOUT_MS = 58_000; // /api/avatar declara maxDuration = 60

export type Player = { id: string; player_code: string; avatar_spec: unknown; selfie_path: string | null; avatar_png_path: string | null };
export type SessionRow = { id: string; status: SessionStatus; stage: string | null; progress: number; error: string | null };
export type SessionStatus = "checked_in" | "recording" | "processing" | "ready" | "failed";

const ACTIVE = ["checked_in", "recording", "processing"] as const;
const SESSION_COLS = "id, status, stage, progress, error";
const PLAYER_COLS = "id, player_code, avatar_spec, selfie_path, avatar_png_path";

/** Rechaza si la llamada tarda más de `ms` (toda llamada externa tiene timeout). */
export function withTimeout<T>(p: PromiseLike<T>, what: string, ms = TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new StepError(`${what} tardó demasiado. Revisa tu conexión e intenta de nuevo.`)), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function fail(what: string, error: { message?: string } | null | undefined): never {
  console.error(`[checkin] ${what}`, error?.message);
  throw new StepError(`${what}. Intenta de nuevo.`);
}

/**
 * Cliente de Supabase del navegador. En desarrollo, sin variables NEXT_PUBLIC_*, apunta a un
 * Supabase local ficticio (las pruebas interceptan sus rutas); en producción exige las variables.
 */
export function getClient(): SupabaseClient {
  const dev = process.env.NODE_ENV !== "production";
  return createClient({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? (dev ? "http://127.0.0.1:54321" : undefined),
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? (dev ? "anon-key-de-desarrollo" : undefined),
  });
}

export async function signIn(sb: SupabaseClient): Promise<string> {
  try {
    return await withTimeout(ensureAnonymousSession(sb), "Iniciar tu sesión");
  } catch (e) {
    if (e instanceof StepError) throw e;
    throw new StepError("No pudimos iniciar tu sesión. Intenta de nuevo.");
  }
}

export async function courtExists(sb: SupabaseClient, courtId: string): Promise<boolean> {
  const { data, error } = await withTimeout(sb.from("courts").select("id").eq("id", courtId), "Buscar la cancha");
  if (error) fail("No pudimos consultar la cancha", error);
  return (data?.length ?? 0) > 0;
}

/** Crea o reusa la fila de `players`; el `player_code` lo genera la base de datos. */
export async function getOrCreatePlayer(sb: SupabaseClient, uid: string): Promise<Player> {
  const found = await withTimeout(sb.from("players").select(PLAYER_COLS).eq("id", uid), "Buscar tu perfil");
  if (found.error) fail("No pudimos leer tu perfil", found.error);
  if (found.data?.[0]) return found.data[0] as Player;
  const made = await withTimeout(sb.from("players").insert({ id: uid }).select(PLAYER_COLS), "Crear tu perfil");
  if (made.error?.code === "23505") {
    // otra pestaña lo creó al mismo tiempo: se reusa
    const again = await withTimeout(sb.from("players").select(PLAYER_COLS).eq("id", uid), "Buscar tu perfil");
    if (again.data?.[0]) return again.data[0] as Player;
  }
  if (made.error || !made.data?.[0]) fail("No pudimos crear tu ID de jugador", made.error);
  return made.data[0] as Player;
}

/** Se reanuda cualquier sesión activa (checked_in, recording o processing) de las últimas 3 h. */
const RESUME_WINDOW_MS = 3 * 60 * 60 * 1000;

export async function findActiveSession(sb: SupabaseClient, uid: string, courtId: string): Promise<SessionRow | null> {
  const since = new Date(Date.now() - RESUME_WINDOW_MS).toISOString();
  const { data, error } = await withTimeout(
    sb.from("sessions").select(SESSION_COLS).eq("player_id", uid).eq("court_id", courtId).in("status", [...ACTIVE]).gte("started_at", since).order("started_at", { ascending: false }).limit(1),
    "Buscar tu sesión",
  );
  if (error) fail("No pudimos leer tu sesión", error);
  return (data?.[0] as SessionRow | undefined) ?? null;
}

export async function createSession(sb: SupabaseClient, courtId: string): Promise<SessionRow> {
  const { data, error } = await withTimeout(sb.from("sessions").insert({ court_id: courtId }).select(SESSION_COLS), "Crear tu sesión");
  if (error || !data?.[0]) fail("No pudimos registrarte en la cancha", error);
  return data[0] as SessionRow;
}

export async function fetchSession(sb: SupabaseClient, id: string): Promise<SessionRow | null> {
  const { data, error } = await withTimeout(sb.from("sessions").select(SESSION_COLS).eq("id", id), "Leer tu sesión");
  if (error) return null;
  return (data?.[0] as SessionRow | undefined) ?? null;
}

/** Subida directa del navegador a Storage (la foto nunca pasa por una ruta de Next: límite de 4.5 MB). */
export async function uploadSelfie(sb: SupabaseClient, uid: string, photo: Blob): Promise<string> {
  const ext = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
  const path = `${uid}/selfie.${ext}`;
  const { error } = await withTimeout(
    sb.storage.from("selfies").upload(path, photo, { upsert: true, contentType: photo.type || "image/jpeg" }),
    "Subir tu foto",
    45_000,
  );
  if (error) fail("No pudimos subir tu foto", error);
  return path;
}

/** Encabezado con la sesión: /api/avatar la acepta aunque Safari no haya guardado las cookies. */
export async function sessionHeaders(sb: SupabaseClient): Promise<Record<string, string>> {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Pide el avatar a /api/avatar (que lee la foto desde Storage). */
export async function requestAvatar(sb: SupabaseClient, selfiePath: string): Promise<AvatarSpec> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AVATAR_TIMEOUT_MS);
  try {
    const res = await fetch("/api/avatar", {
      method: "POST",
      headers: { "content-type": "application/json", ...(await sessionHeaders(sb)) },
      body: JSON.stringify({ selfie_path: selfiePath }),
      signal: ctl.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { avatar_spec?: unknown; error?: string; retryable?: boolean };
    if (!res.ok) {
      throw new StepError(body.error ?? "No pudimos crear tu avatar. Intenta de nuevo.", body.retryable ?? res.status >= 500);
    }
    const parsed = AvatarSpecSchema.safeParse(body.avatar_spec);
    if (!parsed.success) throw new StepError("Recibimos un avatar incompleto. Intenta de nuevo.");
    return parsed.data;
  } catch (e) {
    if (e instanceof StepError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new StepError("Crear tu avatar tardó demasiado. Intenta de nuevo.");
    throw new StepError("No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.");
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadAvatarPng(sb: SupabaseClient, uid: string, png: Blob): Promise<string> {
  const path = `${uid}/avatar.png`;
  const { error } = await withTimeout(sb.storage.from("avatars").upload(path, png, { upsert: true, contentType: "image/png" }), "Subir tu avatar", 45_000);
  if (error) fail("No pudimos guardar la imagen de tu avatar", error);
  return path;
}

export async function saveProfile(
  sb: SupabaseClient,
  uid: string,
  patch: { avatar_spec: AvatarSpec; selfie_path: string | null; avatar_png_path: string | null },
): Promise<void> {
  const { error } = await withTimeout(sb.from("players").update(patch).eq("id", uid), "Guardar tu avatar");
  if (error) fail("No pudimos guardar tu avatar", error);
}
