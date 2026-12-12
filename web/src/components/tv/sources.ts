"use client";
/**
 * Fuentes de la TV (CS-026): Realtime `court:{courtId}`, la repetición firmada y los check-ins.
 * Cada fuente es inyectable: las pruebas (y CS-028) la ponen en `window` y la TV la usa en lugar de la red.
 */
import { z } from "zod";
import { CourtSceneChunkSchema, CourtSceneSchema, type CourtScene } from "@/lib/contracts/court_scene";
import { createClient } from "@/lib/supabase/client";
import type { CheckinSource } from "./roster";

/** Payload del evento `chunk` (CS-027): el chunk va estricto y la latencia viaja al lado. */
export const ChunkPayloadSchema = z.object({
  chunk: CourtSceneChunkSchema,
  latency_ms: z.number().min(0),
  stride: z.number().int().min(1),
});
export type ChunkPayload = z.infer<typeof ChunkPayloadSchema>;

export interface RealtimeSource {
  /** Se suscribe al canal `court:{courtId}`; devuelve cómo cancelar. */
  subscribe(courtId: string, onPayload: (payload: unknown) => void): () => void;
}

declare global {
  interface Window {
    /** Gancho de pruebas: reemplaza a Supabase Realtime. */
    __tvRealtime?: RealtimeSource;
    /** Gancho inyectable de check-ins. CS-028 (`subscribeCourtEvents`) lo alimentará; las pruebas lo simulan. */
    __tvCheckin?: CheckinSource;
  }
}

/** Supabase Realtime (broadcast). Lanza si falta la configuración pública. */
function supabaseRealtime(): RealtimeSource {
  return {
    subscribe(courtId, onPayload) {
      const sb = createClient();
      const channel = sb
        .channel(`court:${courtId}`)
        .on("broadcast", { event: "chunk" }, (msg) => onPayload((msg as { payload?: unknown }).payload))
        .subscribe();
      return () => void sb.removeChannel(channel);
    },
  };
}

export const realtimeSource = (): RealtimeSource => window.__tvRealtime ?? supabaseRealtime();

/**
 * Los check-ins de la cancha. Hoy solo existe el gancho inyectable; cuando CS-028 llegue a main,
 * `subscribeCourtEvents` de `@/lib/court-events` alimentará esta misma interfaz sin tocar la pantalla.
 */
export const checkinSource = (): CheckinSource | null => window.__tvCheckin ?? null;

export class SceneUnavailable extends Error {}

async function fetchJson(url: string, timeoutMs: number): Promise<{ status: number; json: unknown }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    const json: unknown = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * La repetición: `GET /api/court/{id}/scene` -> URL firmada -> scene.json. `null` si la cancha no tiene sesión lista;
 * lanza `SceneUnavailable` si falla la red o el archivo no cumple el contrato.
 */
export async function loadReplayScene(courtId: string, timeoutMs = 8000): Promise<CourtScene | null> {
  try {
    const meta = await fetchJson(`/api/court/${encodeURIComponent(courtId)}/scene`, timeoutMs);
    if (meta.status === 404) return null;
    const url = (meta.json as { url?: unknown } | null)?.url;
    if (meta.status !== 200 || typeof url !== "string") throw new SceneUnavailable(`escena ${meta.status}`);
    const file = await fetchJson(url, timeoutMs);
    if (file.status !== 200) throw new SceneUnavailable(`archivo ${file.status}`);
    const parsed = CourtSceneSchema.safeParse(file.json);
    if (!parsed.success) throw new SceneUnavailable("scene.json no cumple el contrato");
    return { ...parsed.data, mode: "replay" };
  } catch (e) {
    throw e instanceof SceneUnavailable ? e : new SceneUnavailable(e instanceof Error ? e.message : "sin red");
  }
}
