/**
 * Llegadas a la cancha (CS-026): un jugador que hace check-in reemplaza a su invitado en la escena.
 * La fuente de eventos se inyecta (`CheckinSource`); CS-028 (`subscribeCourtEvents`) la alimentará.
 */
import type { CourtScene, ScenePlayer } from "@/lib/contracts/court_scene";

export interface CheckinEvent {
  /** pista de la escena que corresponde al jugador; si falta, entra por el primer invitado */
  track_id?: number;
  player_code: string;
  display_name?: string | null;
  /** PNG público del mini avatar (players.avatar_png_path ya resuelto) */
  avatar_url?: string | null;
  avatar_spec?: ScenePlayer["avatar_spec"];
}

/** Quien emita check-ins: devuelve la función para dejar de escuchar. */
export interface CheckinSource {
  subscribe(onCheckin: (e: CheckinEvent) => void): () => void;
}

export type RosterOverrides = Record<number, Pick<CheckinEvent, "player_code" | "display_name" | "avatar_spec">>;

/** La pista del invitado que se reemplaza: la indicada si existe, o el invitado de menor id. */
export function resolveCheckinTrack(scene: CourtScene, e: CheckinEvent, taken: RosterOverrides): number | null {
  if (e.track_id !== undefined && scene.players.some((p) => p.track_id === e.track_id)) return e.track_id;
  const guest = scene.players
    .filter((p) => !p.is_registered && !p.player_code && !(p.track_id in taken))
    .sort((a, b) => a.track_id - b.track_id)[0];
  return guest ? guest.track_id : null;
}

export function applyOverrides(scene: CourtScene, overrides: RosterOverrides): CourtScene {
  if (!Object.keys(overrides).length) return scene;
  return {
    ...scene,
    players: scene.players.map((p) => {
      const o = overrides[p.track_id];
      return o ? { ...p, player_code: o.player_code, display_name: o.display_name ?? p.display_name, is_registered: true, avatar_spec: o.avatar_spec ?? p.avatar_spec } : p;
    }),
  };
}
