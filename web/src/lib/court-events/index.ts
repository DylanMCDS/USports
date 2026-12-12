/**
 * Suscripción a los eventos públicos de una cancha (CS-028).
 * Consulta `court_events(court_id, after_seq)` cada 2 s con timeout. Si falla, reintenta con backoff.
 * Guarda el último `seq` visto y retoma desde ahí al reconectar (como `Last-Event-ID`), sin duplicar.
 */
import { createClient } from "@/lib/supabase/client";
import { CourtEventSchema, type CourtEvent } from "./schema";

export { CourtEventSchema, PlayerJoinedSchema, AvatarReadySchema, PlayerOnCourtSchema } from "./schema";
export type { CourtEvent, CourtEventKind } from "./schema";

/** Pide los eventos de `courtId` con `seq > afterSeq`, en orden. */
export type FetchCourtEvents = (courtId: string, afterSeq: number) => Promise<unknown[]>;

export type SubscribeOptions = {
  /** Fuente de eventos; por defecto la RPC `court_events` con la anon key. */
  fetchEvents?: FetchCourtEvents;
  /** Último seq ya visto: solo se emiten eventos posteriores. */
  lastSeq?: number;
  intervalMs?: number;
  timeoutMs?: number;
  maxBackoffMs?: number;
  /** Aviso discreto de red (la UI puede mostrarlo sin cortar nada). */
  onError?: (error: unknown) => void;
};

export const rpcCourtEvents: FetchCourtEvents = async (courtId, afterSeq) => {
  const { data, error } = await createClient().rpc("court_events", { court_id: courtId, after_seq: afterSeq });
  if (error) throw new Error(`court_events: ${error.message}`);
  return Array.isArray(data) ? data : [];
};

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`court_events: sin respuesta en ${ms} ms`)), ms);
    p.then(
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

export function subscribeCourtEvents(
  courtId: string,
  onEvent: (e: CourtEvent) => void,
  opts: SubscribeOptions = {},
): () => void {
  const fetchEvents = opts.fetchEvents ?? rpcCourtEvents;
  const intervalMs = opts.intervalMs ?? 2000;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const maxBackoffMs = opts.maxBackoffMs ?? 30_000;
  let lastSeq = opts.lastSeq ?? 0;
  let failures = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = (ms: number) => {
    if (!stopped) timer = setTimeout(poll, ms);
  };

  async function poll() {
    let rows: unknown[];
    try {
      rows = await withTimeout(fetchEvents(courtId, lastSeq), timeoutMs);
    } catch (err) {
      if (stopped) return;
      failures += 1;
      opts.onError?.(err);
      schedule(Math.min(intervalMs * 2 ** failures, maxBackoffMs));
      return;
    }
    if (stopped) return;
    failures = 0;
    for (const row of rows) {
      const parsed = CourtEventSchema.safeParse(row);
      if (!parsed.success) {
        // Payload inválido o con campos privados: se descarta, pero se avisa para no perderlo en silencio.
        opts.onError?.(new Error(`court_events: evento descartado (${parsed.error.issues[0]?.message ?? "inválido"})`));
        continue;
      }
      const ev = parsed.data;
      if (ev.court_id !== courtId || ev.seq <= lastSeq) continue;
      lastSeq = ev.seq;
      try {
        onEvent(ev);
      } catch (err) {
        opts.onError?.(err);
      }
    }
    schedule(intervalMs);
  }

  schedule(0);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

/** URL pública de `avatar_png_path` (bucket `avatars`, lectura pública por URL). */
export function avatarPublicUrl(avatarPngPath: string, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""): string {
  const base = supabaseUrl.replace(/\/+$/, "");
  const path = avatarPngPath.split("/").map(encodeURIComponent).join("/");
  return `${base}/storage/v1/object/public/avatars/${path}`;
}
