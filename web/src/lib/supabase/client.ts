import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mirroredCookies } from "./session-cookies";

export type ClientOptions = { url?: string; anonKey?: string };

/**
 * Cliente de Supabase para el navegador (anon key, sujeto a RLS).
 * Next solo inyecta variables NEXT_PUBLIC_* en el bundle del cliente, por eso se leen literales.
 * `opts` permite inyectar valores en tests.
 */
export function createClient(opts: ClientOptions = {}): SupabaseClient {
  const url = opts.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = opts.anonKey ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Falta NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY. Defínelas en web/.env.local o en Vercel.",
    );
  }
  return createBrowserClient(url, anonKey, { cookies: mirroredCookies() });
}

/** Inicia sesión anónima si no hay sesión (requiere Anonymous sign-ins activado). Devuelve el uid. */
export async function ensureAnonymousSession(supabase: Pick<SupabaseClient, "auth">): Promise<string> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user.id;
  const { data: signed, error } = await supabase.auth.signInAnonymously();
  if (error || !signed.user) throw new Error(`No se pudo iniciar sesión anónima: ${error?.message ?? "sin usuario"}`);
  return signed.user.id;
}
