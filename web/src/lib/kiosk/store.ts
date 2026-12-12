import { createSupabaseKioskStore } from "./supabase-store";
import type { KioskStore } from "./types";

let override: KioskStore | null = null;

/** Los tests inyectan el fake en memoria; en producción es el almacén de Supabase (service role). */
export function setKioskStore(s: KioskStore | null): void {
  override = s;
}
export function getKioskStore(): KioskStore {
  return override ?? createSupabaseKioskStore();
}
