/**
 * Máquina de estados de la TV de la cancha (CS-026). Pura: no toca el reloj, la red ni React; cada evento trae su hora.
 *
 *   en espera ──replay_loaded──▶ repetición ──chunk──▶ en vivo ──(10 s sin chunks)──▶ repetición + aviso
 *                                     ▲                                                    │
 *                                     └──────────────── chunk (el vivo volvió) ◀───────────┘
 *
 * Sin escena de repetición, la caída vuelve a «en espera» (la cancha vacía sigue dibujada: nunca pantalla negra).
 * Tras una caída se reintenta la suscripción con backoff exponencial (2 s, 4 s, ... tope 30 s).
 */

/** Sin datos del vivo durante este tiempo: se vuelve a la repetición. */
export const STALL_MS = 10_000;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 30_000;
/** Buffer de reproducción del vivo: la animación va 2 s por detrás del último dato para ser fluida. */
export const BUFFER_S = 2;

export type TvMode = "waiting" | "replay" | "live";

export interface TvState {
  mode: TvMode;
  /** hay un scene.json de repetición cargado */
  hasReplay: boolean;
  lastChunkAt: number | null;
  /** el vivo se cayó y se está reintentando (de aquí sale el aviso discreto) */
  lost: boolean;
  /** número de intento de resuscripción en curso; 0 si no hay caída */
  attempt: number;
  retryAt: number | null;
  /** última latencia medida por el worker, en ms */
  latencyMs: number | null;
}

export type TvEvent =
  | { type: "replay_loaded" }
  | { type: "replay_missing" }
  | { type: "chunk"; at: number; latencyMs: number }
  | { type: "tick"; at: number }
  | { type: "resubscribed"; at: number };

export interface TvConfig {
  stallMs?: number;
  backoffBaseMs?: number;
}

export const initialState = (): TvState => ({
  mode: "waiting",
  hasReplay: false,
  lastChunkAt: null,
  lost: false,
  attempt: 0,
  retryAt: null,
  latencyMs: null,
});

/** Espera antes del intento `attempt` (1 = el primero tras la caída). */
export function backoffMs(attempt: number, baseMs = BACKOFF_BASE_MS): number {
  return Math.min(baseMs * 2 ** Math.max(0, attempt - 1), BACKOFF_MAX_MS);
}

/** Modo al que se vuelve cuando no hay vivo. */
const fallback = (s: TvState): TvMode => (s.hasReplay ? "replay" : "waiting");

export function reduce(state: TvState, event: TvEvent, cfg: TvConfig = {}): TvState {
  const stallMs = cfg.stallMs ?? STALL_MS;
  const base = cfg.backoffBaseMs ?? BACKOFF_BASE_MS;
  switch (event.type) {
    case "replay_loaded":
      return { ...state, hasReplay: true, mode: state.mode === "waiting" ? "replay" : state.mode };
    case "replay_missing":
      return { ...state, hasReplay: false, mode: state.mode === "replay" ? "waiting" : state.mode };
    case "chunk":
      return { ...state, mode: "live", lastChunkAt: event.at, lost: false, attempt: 0, retryAt: null, latencyMs: event.latencyMs };
    case "tick": {
      if (state.mode !== "live" || state.lastChunkAt === null) return state;
      if (event.at - state.lastChunkAt < stallMs) return state;
      return { ...state, mode: fallback(state), lost: true, attempt: 1, retryAt: event.at + backoffMs(1, base) };
    }
    case "resubscribed": {
      if (!state.lost) return state;
      const attempt = state.attempt + 1;
      return { ...state, attempt, retryAt: event.at + backoffMs(attempt, base) };
    }
  }
}

/** ¿Toca volver a suscribirse al canal? Solo tras una caída y cuando venció el backoff. */
export function shouldResubscribe(state: TvState, now: number): boolean {
  return state.lost && state.retryAt !== null && now >= state.retryAt;
}
