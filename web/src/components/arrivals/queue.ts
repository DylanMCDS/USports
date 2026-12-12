/** Fila de llegadas (CS-029): pura, en orden y sin repetir a nadie (por `player_code`). */
import type { AvatarSpec } from "@/lib/contracts";

export type Arrival = {
  player_code: string;
  alias: string;
  avatar_spec: AvatarSpec;
  avatar_png_path: string;
};

export type Queue = {
  /** Quien está en pantalla ahora. */
  current: Arrival | null;
  pending: Arrival[];
  /** Códigos que ya entraron a la fila, estén en pantalla, esperando o ya mostrados. */
  seen: readonly string[];
};

export const EMPTY_QUEUE: Queue = { current: null, pending: [], seen: [] };

export function enqueue(q: Queue, a: Arrival): Queue {
  if (q.seen.includes(a.player_code)) return q;
  const seen = [...q.seen, a.player_code];
  return q.current ? { ...q, pending: [...q.pending, a], seen } : { ...q, current: a, seen };
}

export function advance(q: Queue): Queue {
  const [next = null, ...pending] = q.pending;
  return { ...q, current: next, pending };
}
