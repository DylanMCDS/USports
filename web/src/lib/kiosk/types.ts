/** Tipos y puerto de almacenamiento de la tablet de la cancha (CS-051). */

export const TURN_MS = 2 * 60_000; // Un turno vence a los 2 min de empezar.
export const WAIT_MAX_MS = 10 * 60_000; // Quien espera en la fila más de esto sale de ella.
export const CODE_TTL_MS = 10 * 60_000; // El código de emparejamiento sirve una vez y vence.
export const ONLINE_MS = 30_000; // Una tablet está en línea si su último latido es de hace menos de esto.

export type TurnStatus = "waiting" | "in_turn" | "taken" | "cancelled" | "expired";

export type Turn = {
  id: string;
  court_id: string;
  player_id: string;
  status: TurnStatus;
  created_at: string;
  expires_at: string;
};

export type Device = { court_id: string; token_hash: string; paired_at: string; last_seen_at: string };

export type PhotoBytes = { bytes: Uint8Array; contentType: "image/jpeg" | "image/png" | "image/webp" };

/**
 * Todo lo que la lógica necesita de la base y de Storage. La implementación real usa la service role
 * (`supabase-store.ts`); los tests usan `memory-store.ts`. Los cambios de estado son compare-and-set.
 */
export interface KioskStore {
  courtExists(courtId: string): Promise<boolean>;
  playerIdByCode(playerCode: string): Promise<string | null>;
  playerExists(playerId: string): Promise<boolean>;

  /** Guarda el código (solo su hash) e invalida los anteriores sin usar de esa cancha. */
  putPairingCode(c: { code_hash: string; court_id: string; expires_at: string }): Promise<void>;
  /** Marca el código como usado de forma atómica; null si no existe, ya se usó o venció. */
  consumePairingCode(codeHash: string, nowIso: string): Promise<{ court_id: string } | null>;

  /** Una tablet por cancha: emparejar de nuevo reemplaza al dispositivo anterior. */
  upsertDevice(d: Device): Promise<void>;
  deviceByTokenHash(tokenHash: string): Promise<Device | null>;
  deviceForCourt(courtId: string): Promise<Device | null>;
  touchDevice(courtId: string, atIso: string): Promise<void>;

  /** Turnos `waiting` e `in_turn` de la cancha, del más antiguo al más nuevo. */
  activeTurns(courtId: string): Promise<Turn[]>;
  activeTurnForPlayer(playerId: string): Promise<Turn | null>;
  /** El turno más reciente del jugador en esa cancha, en cualquier estado. */
  latestTurn(playerId: string, courtId: string): Promise<Turn | null>;
  insertTurn(t: Omit<Turn, "id">): Promise<Turn>;
  /** Cambia el turno solo si sigue en `from`; devuelve null si ya cambió. */
  transitionTurn(id: string, from: TurnStatus, patch: { status: TurnStatus; expires_at?: string }): Promise<Turn | null>;

  /** Sube a `selfies/{player_id}/selfie.{ext}` (privado) y guarda `players.selfie_path`. Devuelve la ruta. */
  saveSelfie(playerId: string, photo: PhotoBytes): Promise<string>;
}
