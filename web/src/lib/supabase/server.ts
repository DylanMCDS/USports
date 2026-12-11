import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

function assertServer(): void {
  if (typeof window !== "undefined") {
    throw new Error("Este módulo es solo de servidor y no puede usarse en el navegador.");
  }
}


/** Cliente de Supabase para Server Components y Route Handlers (anon key + cookies del usuario, sujeto a RLS). */
export async function createClient(): Promise<SupabaseClient> {
  assertServer();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY (web/.env.local o Vercel).");
  }
  const cookieStore = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) cookieStore.set(name, value, options);
        } catch {
          // Llamado desde un Server Component: las cookies son de solo lectura; se ignora.
        }
      },
    },
  });
}
