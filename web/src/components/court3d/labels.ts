/**
 * Datos de la escena que no son 3D: nombres visibles, el más rápido y el balón interpolado. Puro (sin three).
 */
import type { CourtScene, ScenePlayer, SceneFrame } from "@/lib/contracts/court_scene";

/**
 * Nombre visible por track: el player code si existe; si no, «Jugador N» numerando SOLO a los invitados en el orden
 * de `players` (nunca el track id crudo, que no significa nada en pantalla).
 */
export function playerLabels(players: ScenePlayer[]): Map<number, string> {
  const out = new Map<number, string>();
  let guest = 0;
  for (const p of players) {
    const code = p.player_code?.trim();
    out.set(p.track_id, code ? code : `Jugador ${++guest}`);
  }
  return out;
}

/** km/h con 1 decimal como máximo (DESIGN: sin precisión falsa). */
export const formatKmh = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

/** El track con más velocidad; empate -> el track id menor (estable). null si no hay nadie. */
export function fastestTrack(speeds: Iterable<[number, number]>): number | null {
  let best: number | null = null;
  let bestV = -Infinity;
  for (const [id, v] of speeds) {
    if (v > bestV + 1e-9 || (Math.abs(v - bestV) <= 1e-9 && best !== null && id < best)) {
      best = id;
      bestV = v;
    }
  }
  return best;
}

function frameAt(frames: SceneFrame[], t: number) {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface SampledBall {
  x: number;
  y: number;
  z: number;
  holder: number | null;
}

/** Balón interpolado entre frames (el poseedor es el del frame más cercano). null si no hay balón. */
export function sampleBall(scene: CourtScene, t: number): SampledBall | null {
  const fr = scene.frames;
  if (fr.length === 0) return null;
  const i = fr[0].t > t ? 0 : frameAt(fr, t);
  const a = fr[i];
  const b = fr[Math.min(i + 1, fr.length - 1)];
  if (!a.ball && !b.ball) return null;
  if (!a.ball || !b.ball || a === b) {
    const only = (a.ball && (t - a.t <= b.t - t || !b.ball) ? a.ball : b.ball)!;
    return { x: only.x, y: only.y, z: only.z, holder: only.holder_track_id };
  }
  const f = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-9, b.t - a.t)));
  const l = (u: number, v: number) => u + (v - u) * f;
  const near = f >= 0.5 ? b.ball : a.ball;
  return { x: l(a.ball.x, b.ball.x), y: l(a.ball.y, b.ball.y), z: l(a.ball.z, b.ball.z), holder: near.holder_track_id };
}
