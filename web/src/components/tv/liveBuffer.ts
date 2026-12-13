/**
 * Buffer del vivo (CS-026): acumula los chunks de CS-027 en una escena `live` y lleva el cabezal de reproducción
 * 2 s por detrás del último dato, para que la animación sea fluida aunque los chunks lleguen a golpes. Puro.
 */
import type { CourtScene, CourtSceneChunk, SceneFrame, ScenePlayer } from "@/lib/contracts/court_scene";
import { BUFFER_S } from "./tvMachine";

/** Segundos de frames que se conservan (más viejos ya no se pueden ver con un buffer de 2 s). */
export const KEEP_S = 30;

/** Un jugador sale del roster cuando ningún frame de estos últimos segundos lo trae. */
export const ROSTER_KEEP_S = 3;

export interface LiveBuffer {
  courtId: string;
  players: ScenePlayer[];
  totals: CourtScene["totals"];
  frames: SceneFrame[];
  /** `half_court` del último chunk que lo trajo; sin el campo (worker viejo) se queda en false. */
  halfCourt?: boolean;
  lastSeq: number | null;
}

export const emptyLive = (courtId: string): LiveBuffer => ({ courtId, players: [], totals: [], frames: [], lastSeq: null });

/**
 * Fusiona el roster por `track_id` en vez de reemplazarlo: el worker deja de listar a un track antes de que el
 * cabezal (2 s atrás) termine de reproducir sus frames.
 */
function mergeRoster(prev: ScenePlayer[], next: ScenePlayer[] = [], frames: SceneFrame[]): ScenePlayer[] {
  const byTrack = new Map([...prev, ...next].map((p) => [p.track_id, p]));
  const since = (frames.at(-1)?.t ?? 0) - ROSTER_KEEP_S;
  const seen = new Set(frames.filter((f) => f.t >= since).flatMap((f) => f.players.map((p) => p.track_id)));
  return [...byTrack.values()].filter((p) => seen.has(p.track_id));
}

/** Suma un chunk. Los frames repetidos o anteriores al último se descartan (chunks fuera de orden o reenviados). */
export function addChunk(buf: LiveBuffer, chunk: CourtSceneChunk): LiveBuffer {
  let last = buf.frames.at(-1)?.t ?? -Infinity;
  const fresh: SceneFrame[] = [];
  for (const f of [...chunk.frames].sort((a, b) => a.t - b.t)) {
    if (f.t > last) {
      fresh.push(f);
      last = f.t;
    }
  }
  const frames = [...buf.frames, ...fresh];
  const newest = frames.at(-1)?.t ?? 0;
  const keep = frames.filter((f) => f.t >= newest - KEEP_S);
  return {
    ...buf,
    players: mergeRoster(buf.players, chunk.players, keep),
    totals: chunk.totals ?? buf.totals,
    halfCourt: chunk.half_court ?? buf.halfCourt,
    frames: keep,
    lastSeq: Math.max(buf.lastSeq ?? chunk.seq, chunk.seq),
  };
}

export const newestT = (buf: LiveBuffer): number => buf.frames.at(-1)?.t ?? 0;

/** La escena que consume <VirtualCourt3D>: solo con frames de jugadores que ya están en el roster. */
export function liveScene(buf: LiveBuffer): CourtScene {
  const known = new Set(buf.players.map((p) => p.track_id));
  const frames: SceneFrame[] = (buf.frames.length ? buf.frames : [{ t: 0, players: [], ball: null }]).map((f) => ({
    ...f,
    players: f.players.filter((p) => known.has(p.track_id)),
  }));
  return {
    court_id: buf.courtId,
    session_id: null,
    mode: "live",
    fps: 10,
    duration_s: frames.at(-1)?.t ?? 0,
    half_court: buf.halfCourt ?? false,
    estimated: true,
    method_notes: "Estimado por visión en vivo: solo posiciones y poses, sin guardar video.",
    players: buf.players,
    frames,
    totals: buf.totals,
  };
}

/**
 * Cabezal de reproducción. Avanza con el reloj real; arranca (o se reajusta si se desvía más de 1.5 s) a
 * `newest - BUFFER_S`, y nunca pasa del último dato.
 */
export function nextPlayhead(prev: number | null, dtS: number, newest: number, bufferS = BUFFER_S): number {
  const target = Math.max(0, newest - bufferS);
  if (prev === null) return target;
  const advanced = Math.min(prev + dtS, newest);
  return Math.abs(advanced - target) > 1.5 ? target : advanced;
}
