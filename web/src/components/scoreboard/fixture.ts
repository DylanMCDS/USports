/**
 * Escenas sintéticas para el marcador: valores controlados para los tests y la vista de fixture.
 * Todo es demo (demo_data: true): no sale de ningún video real.
 */
import type { CourtScene, ScenePlayer } from "@/lib/contracts/court_scene";

type FramePlayer = CourtScene["frames"][number]["players"][number];
type Pose = FramePlayer["pose"];

const POSE: Pose = {
  yaw: 0,
  spineFwd: 0.2,
  spineTwist: 0,
  headFwd: 0,
  headYaw: 0,
  headTilt: 0,
  shLFwd: -0.5,
  shLAbd: 0.12,
  elL: 0.9,
  shRFwd: 0.5,
  shRAbd: 0.12,
  elR: 0.9,
  hipLFwd: 0.4,
  hipLAbd: 0.05,
  kneeL: 0.6,
  hipRFwd: -0.4,
  hipRAbd: 0.05,
  kneeR: 0.2,
  rootY: 0,
};

const SPEC: ScenePlayer["avatar_spec"] = {
  skin_tone: "#8d5a3b",
  hair: { style: "short", color: "#1a1412" },
  top: { type: "jersey", primary: "#1f3a8a", secondary: "#f5c518", number: "23", text: "SOL" },
  bottom: { type: "shorts", color: "#111827", stripe: "#f5c518" },
  shoes: { primary: "#f9fafb", accent: "#ef4444" },
  accessories: [],
  build: "athletic",
  signature: "Jugador de demostración",
  confidence: 0.9,
} as ScenePlayer["avatar_spec"];

export interface FixturePlayer {
  trackId: number;
  code: string | null;
  name?: string | null;
  /** km/h en el segundo t. */
  speed: (t: number) => number;
  /** metros sobre el piso en el segundo t (salto). */
  airborne?: (t: number) => number;
  /** carril fijo en y (0-15). */
  lane: number;
  /** segundos en los que el jugador aparece en cuadro; por defecto siempre. */
  present?: (t: number) => boolean;
}

export interface FixtureOptions {
  durationS: number;
  players: FixturePlayer[];
  holder?: (t: number) => number | null;
  mode?: "replay" | "live";
}

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/** Ida y vuelta entre 1 y 27 m: la posición avanza lo que dice la velocidad. */
function bounce(s: number): number {
  const span = 26;
  const m = ((s % (2 * span)) + 2 * span) % (2 * span);
  return 1 + (m <= span ? m : 2 * span - m);
}

export function buildScene(opts: FixtureOptions): CourtScene {
  const fps = 10;
  const n = Math.round(opts.durationS * fps) + 1;
  const travelled = new Map<number, number>();
  const frames: CourtScene["frames"] = [];
  for (let i = 0; i < n; i++) {
    const t = round(i / fps, 1);
    const players: FramePlayer[] = [];
    for (const p of opts.players) {
      if (p.present && !p.present(t)) continue;
      const v = Math.max(0, p.speed(t));
      const s = (travelled.get(p.trackId) ?? 0) + (i === 0 ? 0 : v / 3.6 / fps);
      travelled.set(p.trackId, s);
      players.push({
        track_id: p.trackId,
        x: round(bounce(s)),
        y: p.lane,
        heading_rad: 0,
        speed_kmh: round(v, 2),
        airborne_m: round(Math.max(0, p.airborne?.(t) ?? 0), 2),
        pose: POSE,
      });
    }
    const holder = opts.holder?.(t) ?? null;
    const hp = players.find((p) => p.track_id === holder);
    frames.push({
      t,
      players,
      ball: hp ? { x: hp.x, y: hp.y, z: 1, holder_track_id: holder } : null,
    });
  }

  // Totales independientes del marcador: máximo crudo y distancia recorrida en el carril.
  const totals: CourtScene["totals"] = opts.players.map((p) => {
    const speeds = frames.flatMap((f) => f.players.filter((q) => q.track_id === p.trackId).map((q) => q.speed_kmh));
    const top = speeds.length ? Math.max(...speeds) : 0;
    const avg = speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
    return {
      track_id: p.trackId,
      distance_m: round(travelled.get(p.trackId) ?? 0, 2),
      top_speed_kmh: round(top, 2),
      avg_speed_kmh: round(avg, 2),
      sprints: 0,
      touches: 0,
    };
  });

  return {
    court_id: "cancha-demo",
    session_id: null,
    mode: opts.mode ?? "replay",
    fps: 10,
    duration_s: opts.durationS,
    half_court: false,
    estimated: true,
    method_notes: "Escena sintética de demostración. Estimado por visión.",
    players: opts.players.map((p) => ({
      track_id: p.trackId,
      player_code: p.code,
      display_name: p.name ?? null,
      is_registered: p.code !== null,
      avatar_spec: SPEC,
      color_confidence: 1,
    })),
    frames,
    totals,
  };
}

/** Escena de muestra para la vista del marcador: 5 jugadores, un sprint, un salto y un robo. */
export function demoScene(): CourtScene {
  const step = (t0: number, t1: number, hi: number, lo: number) => (t: number) => (t >= t0 && t < t1 ? hi : lo);
  return buildScene({
    durationS: 20,
    players: [
      { trackId: 1, code: "US-7F3K", lane: 3, speed: (t) => (t >= 6 && t < 9 ? 27.4 : 12 + Math.sin(t) * 2) },
      { trackId: 2, code: "K7QM4P", name: "Mateo", lane: 6, speed: (t) => 15 + Math.cos(t / 2) * 2 },
      { trackId: 3, code: "R2D9XL", lane: 9, speed: step(12, 14, 19.5, 9), airborne: step(15, 15.4, 0.62, 0) },
      { trackId: 4, code: "P4N8QT", lane: 12, speed: () => 7.5 },
      { trackId: 5, code: null, name: "Invitado", lane: 14, speed: () => 4 },
    ],
    holder: (t) => (t < 10 ? 2 : 4),
  });
}
