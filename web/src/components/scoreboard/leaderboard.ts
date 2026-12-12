/**
 * Lógica pura del marcador tipo transmisión. Sin estado global: cada llamada depende solo de (scene, t).
 * Todo número es una estimación por visión.
 */
import type { CourtScene } from "@/lib/contracts/court_scene";

export type Metric = "top_speed" | "distance" | "sprints";

export interface Leader {
  trackId: number;
  label: string;
  /** velocidad suavizada en 1 s, km/h */
  speedKmh: number;
}

export interface RankRow {
  trackId: number;
  label: string;
  /** suavizada en 1 s; null si el jugador no está en cuadro */
  currentKmh: number | null;
  topSpeedKmh: number;
  distanceM: number;
  sprints: number;
  hasBall: boolean;
}

export type ScoreEventKind = "sprint" | "record" | "jump" | "steal";

export interface ScoreEvent {
  kind: ScoreEventKind;
  t: number;
  trackId: number;
  label: string;
  value: number | null;
  text: string;
}

/** Umbrales del marcador (km/h, s, m). */
export const SPRINT_KMH = 18;
const SPRINT_REARM_KMH = 16;
const SMOOTH_S = 1;
const LEAD_MARGIN_KMH = 1;
const LEAD_HOLD_S = 0.5;
const JUMP_M = 0.3;
const JUMP_REARM_M = 0.1;
/** Un cambio de poseedor cuenta como robo si los dos jugadores estaban a más de esto. */
const STEAL_MIN_DIST_M = 4;
/** Hueco máximo entre cuadros para seguir sumando distancia o mantener la posesión. */
const MAX_GAP_S = 1.5;
const EPS = 1e-6;

type Episode = { kind: ScoreEventKind; i0: number; i1: number; trackId: number };

interface Analysis {
  n: number;
  lastT: number;
  times: number[];
  tracks: number[];
  labels: Map<number, string>;
  /** [frame][trackIndex]: NaN si el jugador no está en ese cuadro */
  smooth: Float64Array[];
  top: Float64Array[];
  dist: Float64Array[];
  sprints: Int32Array[];
  leader: Int32Array;
  episodes: Episode[];
}

const cache = new WeakMap<CourtScene, Analysis>();

export function playerLabel(scene: CourtScene, trackId: number): string {
  const p = scene.players.find((q) => q.track_id === trackId);
  return p?.player_code ?? p?.display_name ?? `Jugador ${trackId}`;
}

export const fmt1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

function analyze(scene: CourtScene): Analysis {
  const hit = cache.get(scene);
  const lastT = scene.frames.at(-1)?.t ?? -1;
  if (hit && hit.n === scene.frames.length && hit.lastT === lastT) return hit;

  const frames = scene.frames;
  const n = frames.length;
  const ids = new Set<number>(scene.players.map((p) => p.track_id));
  for (const f of frames) for (const p of f.players) ids.add(p.track_id);
  const tracks = [...ids];
  const idx = new Map(tracks.map((id, i) => [id, i]));
  const m = tracks.length;
  const labels = new Map(tracks.map((id) => [id, playerLabel(scene, id)]));

  const times = frames.map((f) => f.t);
  const smooth: Float64Array[] = [];
  const top: Float64Array[] = [];
  const dist: Float64Array[] = [];
  const sprints: Int32Array[] = [];
  const leader = new Int32Array(n).fill(-1);
  const episodes: Episode[] = [];

  // Ventana de 1 s por jugador: cuadros (t, v) que siguen dentro.
  const win: { t: number; v: number }[][] = tracks.map(() => []);
  const winSum = new Float64Array(m);
  const curTop = new Float64Array(m);
  const curDist = new Float64Array(m);
  const curSprints = new Int32Array(m);
  const last: ({ t: number; v: number; x: number; y: number } | null)[] = tracks.map(() => null);
  const sprintOpen: (Episode | null)[] = tracks.map(() => null);
  const jumpOpen: (Episode | null)[] = tracks.map(() => null);
  /** récord abierto del sprint en curso: como mucho uno por sprint */
  const recordOpen: (Episode | null)[] = tracks.map(() => null);
  const closeSprint = (k: number, end: number) => {
    if (sprintOpen[k]) sprintOpen[k]!.i1 = end;
    if (recordOpen[k]) recordOpen[k]!.i1 = end;
    sprintOpen[k] = null;
    recordOpen[k] = null;
  };
  let sessionTop = 0;
  let lead = -1;
  let challenger = -1;
  let since = 0;
  let lastHolder: { id: number; t: number } | null = null;

  for (let i = 0; i < n; i++) {
    const f = frames[i];
    const s = new Float64Array(m).fill(NaN);
    const present = new Map<number, (typeof f.players)[number]>();
    for (const p of f.players) present.set(p.track_id, p);

    for (const p of f.players) {
      const k = idx.get(p.track_id)!;
      const w = win[k];
      w.push({ t: f.t, v: p.speed_kmh });
      winSum[k] += p.speed_kmh;
      while (w.length && w[0].t < f.t - SMOOTH_S - EPS) winSum[k] -= w.shift()!.v;
      s[k] = winSum[k] / w.length;

      const prev = last[k];
      if (prev && f.t - prev.t <= MAX_GAP_S) curDist[k] += (((prev.v + p.speed_kmh) / 2) * (f.t - prev.t)) / 3.6;
      last[k] = { t: f.t, v: p.speed_kmh, x: p.x, y: p.y };
      curTop[k] = Math.max(curTop[k], p.speed_kmh);

      // Sprint: flanco de subida a 18 km/h; se rearma solo al bajar de 16.
      const open = sprintOpen[k];
      if (!open && p.speed_kmh >= SPRINT_KMH) {
        const ep: Episode = { kind: "sprint", i0: i, i1: Infinity, trackId: p.track_id };
        sprintOpen[k] = ep;
        episodes.push(ep);
        curSprints[k] += 1;
        // Récord de la sesión: como mucho uno por sprint, cuando supera la marca previa.
        if (p.speed_kmh > sessionTop) {
          recordOpen[k] = { ...ep, kind: "record" };
          episodes.push(recordOpen[k]!);
        }
      } else if (open && p.speed_kmh < SPRINT_REARM_KMH) {
        closeSprint(k, i - 1);
      } else if (open && !recordOpen[k] && p.speed_kmh > sessionTop) {
        recordOpen[k] = { kind: "record", i0: i, i1: Infinity, trackId: p.track_id };
        episodes.push(recordOpen[k]!);
      }

      const jo = jumpOpen[k];
      if (!jo && p.airborne_m >= JUMP_M) {
        const ep: Episode = { kind: "jump", i0: i, i1: Infinity, trackId: p.track_id };
        jumpOpen[k] = ep;
        episodes.push(ep);
      } else if (jo && p.airborne_m < JUMP_REARM_M) {
        jo.i1 = i - 1;
        jumpOpen[k] = null;
      }
    }
    for (const p of f.players) sessionTop = Math.max(sessionTop, p.speed_kmh);

    // Jugadores que salieron de cuadro: se cierran sus episodios.
    for (let k = 0; k < m; k++) {
      if (present.has(tracks[k])) continue;
      if (last[k] && f.t - last[k]!.t > MAX_GAP_S) {
        win[k] = [];
        winSum[k] = 0;
      }
      if (sprintOpen[k]) closeSprint(k, i - 1);
      if (jumpOpen[k]) {
        jumpOpen[k]!.i1 = i - 1;
        jumpOpen[k] = null;
      }
    }

    // Robo: cambio de poseedor entre dos jugadores lejanos.
    const holder = f.ball?.holder_track_id ?? null;
    if (holder !== null) {
      if (lastHolder && lastHolder.id !== holder && f.t - lastHolder.t <= MAX_GAP_S) {
        const a = present.get(lastHolder.id);
        const b = present.get(holder);
        if (a && b && Math.hypot(a.x - b.x, a.y - b.y) > STEAL_MIN_DIST_M)
          episodes.push({ kind: "steal", i0: i, i1: i, trackId: holder });
      }
      lastHolder = { id: holder, t: f.t };
    }

    // Líder de velocidad, con histéresis: no cambia por un adelanto menor a 1 km/h o de menos de 0.5 s.
    let best = -1;
    for (let k = 0; k < m; k++) if (!Number.isNaN(s[k]) && (best < 0 || s[k] > s[best])) best = k;
    if (lead < 0 || Number.isNaN(s[lead])) {
      lead = best;
      challenger = -1;
    } else {
      let rival = -1;
      for (let k = 0; k < m; k++) if (k !== lead && !Number.isNaN(s[k]) && (rival < 0 || s[k] > s[rival])) rival = k;
      if (rival >= 0 && s[rival] > s[lead] + LEAD_MARGIN_KMH) {
        if (challenger !== rival) {
          challenger = rival;
          since = f.t;
        }
        if (f.t - since >= LEAD_HOLD_S - EPS) {
          lead = rival;
          challenger = -1;
        }
      } else challenger = -1;
    }
    leader[i] = lead;

    smooth.push(s);
    top.push(Float64Array.from(curTop));
    dist.push(Float64Array.from(curDist));
    sprints.push(Int32Array.from(curSprints));
  }

  episodes.sort((a, b) => a.i0 - b.i0);
  const out: Analysis = { n, lastT, times, tracks, labels, smooth, top, dist, sprints, leader, episodes };
  cache.set(scene, out);
  return out;
}

/** Índice del último cuadro con tiempo <= t, o -1. */
function frameAt(a: Analysis, t: number): number {
  let lo = 0;
  let hi = a.n - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (a.times[mid] <= t + EPS) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Velocidad media del jugador en el último segundo hasta t; null si no está en cuadro. */
export function smoothedSpeed(scene: CourtScene, trackId: number, t: number): number | null {
  const a = analyze(scene);
  const i = frameAt(a, t);
  const k = a.tracks.indexOf(trackId);
  if (i < 0 || k < 0) return null;
  const v = a.smooth[i][k];
  return Number.isNaN(v) ? null : v;
}

export function fastestNow(scene: CourtScene, t: number): Leader | null {
  const a = analyze(scene);
  const i = frameAt(a, t);
  if (i < 0 || a.leader[i] < 0) return null;
  const k = a.leader[i];
  const id = a.tracks[k];
  return { trackId: id, label: a.labels.get(id)!, speedKmh: Math.round(a.smooth[i][k] * 10) / 10 };
}

export function rankAt(scene: CourtScene, t: number, metric: Metric): RankRow[] {
  const a = analyze(scene);
  const i = frameAt(a, t);
  if (i < 0) return [];
  const holder = scene.frames[i].ball?.holder_track_id ?? null;
  const rows: RankRow[] = a.tracks
    .map((id, k) => {
      const cur = a.smooth[i][k];
      return {
        trackId: id,
        label: a.labels.get(id)!,
        currentKmh: Number.isNaN(cur) ? null : Math.round(cur * 10) / 10,
        topSpeedKmh: Math.round(a.top[i][k] * 10) / 10,
        distanceM: Math.round(a.dist[i][k] * 10) / 10,
        sprints: a.sprints[i][k],
        hasBall: holder === id,
      };
    })
    .filter((r) => r.currentKmh !== null || r.topSpeedKmh > 0);
  const key = (r: RankRow) => (metric === "top_speed" ? r.topSpeedKmh : metric === "distance" ? r.distanceM : r.sprints);
  return rows.sort((x, y) => key(y) - key(x) || y.topSpeedKmh - x.topSpeedKmh || x.trackId - y.trackId);
}

/** Eventos ocurridos hasta t, en orden. Sprints y saltos muestran su pico hasta t (nunca del futuro). */
export function eventsAt(scene: CourtScene, t: number): ScoreEvent[] {
  const a = analyze(scene);
  const i = frameAt(a, t);
  if (i < 0) return [];
  const out: ScoreEvent[] = [];
  for (const e of a.episodes) {
    if (e.i0 > i) break;
    const label = a.labels.get(e.trackId)!;
    const end = Math.min(e.i1, i);
    let peak = 0;
    for (let j = e.i0; j <= end; j++) {
      const p = scene.frames[j].players.find((q) => q.track_id === e.trackId);
      if (p) peak = Math.max(peak, e.kind === "jump" ? p.airborne_m : p.speed_kmh);
    }
    const value = e.kind === "steal" ? null : e.kind === "jump" ? Math.round(peak * 100) / 100 : Math.round(peak * 10) / 10;
    const text =
      e.kind === "sprint"
        ? `¡Sprint de ${label} a ${fmt1(peak)} km/h!`
        : e.kind === "record"
          ? `¡Nuevo récord: ${label} a ${fmt1(peak)} km/h!`
          : e.kind === "jump"
            ? `¡Salto de ${label}: ${fmt1(peak)} m!`
            : `¡Robo de ${label}!`;
    out.push({ kind: e.kind, t: a.times[e.i0], trackId: e.trackId, label, value, text });
  }
  return out;
}
