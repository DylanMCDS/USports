import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

import { assertServer } from "./assert-server";

/**
 * Cliente con service role: SALTA RLS. Solo en servidor (Route Handlers / Server Actions);
 * assertServer() falla en tiempo de ejecución si se importa desde el navegador.
 */
export function createAdminClient(): SupabaseClient {
  assertServer();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (web/.env.local o Vercel).");
  }
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
