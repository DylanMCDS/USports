// Esqueleto: el comportamiento llega en el siguiente commit.
export const STALL_MS = 10_000;
export type TvMode = "waiting" | "replay" | "live";
export interface TvState {
  mode: TvMode;
  hasReplay: boolean;
  lastChunkAt: number | null;
  lost: boolean;
  attempt: number;
  retryAt: number | null;
  latencyMs: number | null;
}
export type TvEvent =
  | { type: "replay_loaded" }
  | { type: "replay_missing" }
  | { type: "chunk"; at: number; latencyMs: number }
  | { type: "tick"; at: number }
  | { type: "resubscribed"; at: number };
export const initialState = (): TvState => ({ mode: "waiting", hasReplay: false, lastChunkAt: null, lost: false, attempt: 0, retryAt: null, latencyMs: null });
export const backoffMs = (_attempt: number): number => 0;
export const reduce = (state: TvState, _event: TvEvent): TvState => state;
export const shouldResubscribe = (_state: TvState, _now: number): boolean => false;
