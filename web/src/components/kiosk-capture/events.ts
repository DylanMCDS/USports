/**
 * Eventos de turno de foto (`photo_requested` / `photo_taken`, migración 0007) de una cancha.
 * El esquema de `court-events` (CS-028) aún no los conoce y descarta lo que no entiende, así que aquí se
 * leen con un esquema propio sobre la misma RPC pública. Solo llevan código y alias: nunca la foto ni su ruta.
 */
import { z } from "zod";
import { rpcCourtEvents, type FetchCourtEvents } from "@/lib/court-events";
import { sinceNow } from "@/components/arrivals/baseline";

export const PhotoEventSchema = z.object({
  seq: z.number().int().positive(),
  kind: z.enum(["photo_requested", "photo_taken"]),
  court_id: z.string().min(1),
  player_code: z.string().regex(/^US-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/),
  alias: z.string(),
});
export type PhotoEvent = z.infer<typeof PhotoEventSchema>;

/**
 * Escucha los eventos de foto de `courtId` cada `intervalMs`. Lo que ya existía al abrir la pantalla no se
 * repite (línea base); si la red falla, reintenta con el mismo ritmo. Devuelve la función que la apaga.
 */
export function subscribePhotoEvents(
  courtId: string,
  onEvent: (e: PhotoEvent) => void,
  opts: { fetchEvents?: FetchCourtEvents; intervalMs?: number; onError?: (e: unknown) => void } = {},
): () => void {
  const fetchEvents = sinceNow(opts.fetchEvents ?? rpcCourtEvents);
  const intervalMs = opts.intervalMs ?? 2000;
  let last = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poll = async () => {
    try {
      const rows = await fetchEvents(courtId, last);
      for (const row of rows) {
        const seq = Number((row as { seq?: unknown }).seq);
        if (seq > last) last = seq;
        const p = PhotoEventSchema.safeParse(row);
        if (p.success && p.data.court_id === courtId && !stopped) onEvent(p.data);
      }
    } catch (e) {
      opts.onError?.(e);
    }
    if (!stopped) timer = setTimeout(poll, intervalMs);
  };
  timer = setTimeout(poll, 0);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
