/**
 * Avatar guiado por datos (CS-023): muestrea una `court_scene` (frames a 10 fps) para un track y entrega
 * posición, heading y `Joints` completos listos para `Character.setJoints`. Puro: sin three ni WebGL.
 */
import type { CourtScene, SceneFrame } from "@/lib/contracts/court_scene";
import { COURT_POSE_KEYS } from "@/lib/contracts/court_scene";
import { gaitTarget, hipHeight, poseTarget, type Joints, type JointKey } from "./poses";

type FramePlayer = SceneFrame["players"][number];

export interface SampledPlayer {
  /** posición en la cancha (m) */
  x: number;
  y: number;
  /** dirección de desplazamiento (rad, ±π) */
  /** dirección de desplazamiento; ÚNICO ángulo envuelto a ±π (los joints no se envuelven, ver `lerpAngle`) */
  heading: number;
  speedKmh: number;
  /** SOLO informativo: `joints.rootY` ya incluye el salto; no lo sumes de nuevo a la posición vertical */
  airborneInfoM: number;
  /** joints completos (breath y hop en 0; `rootY` ya es la altura absoluta de la cadera) */
  joints: Joints;
  /** balón de dribble en el espacio del personaje; null si no es el poseedor */
  ball: { x: number; y: number; z: number } | null;
  holder: boolean;
  /** 0..1: qué tan creíble es la pose de la escena (ver `poseConfidence`) */
  poseConfidence: number;
  /** 0..1: cuánto de la marcha procedural se mezcló en `joints` */
  gaitWeight: number;
}

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Interpola ángulos por el camino corto. NO envuelve el resultado (a + d*f, puede pasar ligeramente de ±π) para que
 * `blendJoints` (lineal) no dé una vuelta de 2π cerca de ±π.
 */
export function lerpAngle(a: number, b: number, f: number) {
  const d = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return a + d * f;
}
const wrapAngle = (r: number) => ((((r + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/**
 * Criterio de "pose pobre". El contrato no trae confianza por keypoint, y un jugador lejano llega con las
 * piernas sin resolver (pose de reposo: cadera y rodillas casi en 0). Medimos el movimiento de las piernas:
 * `legSpread = |hipL - hipR| + kneeL + kneeR` (rad). Por debajo de `POOR_MIN` la pose es pobre (confianza 0),
 * por encima de `POOR_MAX` es buena (confianza 1), con smoothstep entre ambos. Un jugador realmente parado
 * también tiene legSpread bajo, pero la marcha solo entra con velocidad (`gaitWeight`), así que no se nota.
 */
export const POOR_MIN = 0.12;
export const POOR_MAX = 0.4;
export function poseConfidence(p: { hipLFwd: number; hipRFwd: number; kneeL: number; kneeR: number }) {
  const spread = Math.abs(p.hipLFwd - p.hipRFwd) + Math.abs(p.kneeL) + Math.abs(p.kneeR);
  return smooth(POOR_MIN, POOR_MAX, spread);
}

/**
 * Peso de la marcha: 0 hasta 2.5 km/h (el ruido del tracking de un jugador parado no genera marcha), 1 desde
 * 4.5 km/h, y solo si la pose es pobre.
 */
export const GAIT_ON = { from: 2.5, to: 4.5 };
export function gaitWeight(confidence: number, speedKmh: number) {
  return (1 - confidence) * smooth(GAIT_ON.from, GAIT_ON.to, speedKmh);
}

function frameIndex(frames: SceneFrame[], t: number) {
  // mayor i con frames[i].t <= t
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function toJoints(p: FramePlayer, airborne: number): Joints {
  const j = {
    hop: 0, breath: 0, yaw: 0, spineFwd: 0, spineTwist: 0, headFwd: 0, headYaw: 0, headTilt: 0,
    shLFwd: 0, shLAbd: 0, elL: 0, shRFwd: 0, shRAbd: 0, elR: 0,
    hipLFwd: 0, hipLAbd: 0, kneeL: 0, hipRFwd: 0, hipRAbd: 0, kneeR: 0, rootY: 0,
  } as Joints;
  for (const k of COURT_POSE_KEYS) j[k] = p.pose[k];
  // la escena trae rootY como desplazamiento en metros: lo sumamos a la altura de cadera del esqueleto
  j.rootY = (hipHeight(j.hipLFwd, j.kneeL) + hipHeight(j.hipRFwd, j.kneeR)) / 2 + p.pose.rootY + airborne;
  return j;
}

/** Superpone el brazo de dribble (y el balón) a unos joints; el brazo se compensa por la inclinación de la columna. */
export function overlayDribble(j: Joints, t: number) {
  const d = poseTarget("dribble", t);
  const lean = d.joints.spineFwd - j.spineFwd;
  const out = { ...j };
  out.shRFwd = d.joints.shRFwd + lean;
  out.shRAbd = d.joints.shRAbd;
  out.elR = d.joints.elR;
  out.shLFwd = d.joints.shLFwd + lean;
  out.shLAbd = d.joints.shLAbd;
  out.elL = d.joints.elL;
  out.headFwd = Math.min(out.headFwd, -0.1);
  return { joints: out, ball: d.ball };
}

/** Hueco máximo (s) del track que se interpola; mayor => el jugador no está (null). */
export const MAX_GAP_S = 0.5;
/** Con vecino de un solo lado (antes de aparecer / después de salir) se sujeta como máximo 1 frame (s). */
export const CLAMP_S = 0.1;
const EPS = 1e-9;

/** Devuelve null si el track no está presente en `t` según las reglas de MAX_GAP_S y CLAMP_S. */
export function sampleScene(scene: CourtScene, trackId: number, t: number): SampledPlayer | null {
  const frames = scene.frames;
  if (frames.length === 0) return null;
  const has = (fr: SceneFrame) => fr.players.find((p) => p.track_id === trackId);
  const i = frames[0].t > t ? -1 : frameIndex(frames, t);
  // vecinos acotados a MAX_GAP_S: anterior (<= t) y siguiente (> t) donde el track está presente
  let ia = i;
  while (ia >= 0 && t - frames[ia].t <= MAX_GAP_S + EPS && !has(frames[ia])) ia--;
  if (ia >= 0 && (t - frames[ia].t > MAX_GAP_S + EPS || !has(frames[ia]))) ia = -1;
  let ib = i + 1;
  while (ib < frames.length && frames[ib].t - t <= MAX_GAP_S + EPS && !has(frames[ib])) ib++;
  if (ib < frames.length && (frames[ib].t - t > MAX_GAP_S + EPS || !has(frames[ib]))) ib = frames.length;
  const hasA = ia >= 0;
  const hasB = ib < frames.length;
  let a: SceneFrame;
  let b: SceneFrame;
  if (hasA && hasB && frames[ib].t - frames[ia].t <= MAX_GAP_S + EPS) {
    a = frames[ia];
    b = frames[ib]; // hueco corto: se interpola de lado a lado
  } else {
    // un solo lado (o hueco largo): se sujeta como máximo CLAMP_S sobre el vecino más cercano; si no, null
    const dA = hasA ? t - frames[ia].t : Infinity;
    const dB = hasB ? frames[ib].t - t : Infinity;
    const near = dA <= dB ? dA : dB;
    if (near > CLAMP_S + EPS) return null;
    a = b = dA <= dB ? frames[ia] : frames[ib];
  }
  const tt = t;
  const A = has(a)!;
  const B = has(b)!;
  const span = b.t - a.t;
  const f = a !== b && span > 1e-9 ? Math.max(0, Math.min(1, (tt - a.t) / span)) : 0;
  const lerp = (u: number, v: number) => u + (v - u) * f;

  const ja = toJoints(A, A.airborne_m);
  const jb = toJoints(B, B.airborne_m);
  const joints = { ...ja };
  for (const k of Object.keys(ja) as JointKey[]) {
    joints[k] = k === "rootY" || k === "hop" || k === "breath" ? lerp(ja[k], jb[k]) : lerpAngle(ja[k], jb[k], f);
  }
  const speedKmh = lerp(A.speed_kmh, B.speed_kmh);
  const airborneM = lerp(A.airborne_m, B.airborne_m);

  // pose pobre -> marcha procedural según la velocidad
  const conf = poseConfidence(joints);
  const gw = gaitWeight(conf, speedKmh);
  let out: Joints = joints;
  if (gw > 1e-4) {
    const g = gaitTarget(speedKmh, tt);
    out = { ...joints };
    for (const k of Object.keys(out) as JointKey[]) {
      out[k] = k === "rootY" ? joints[k] + (g[k] + airborneM - joints[k]) * gw : lerpAngle(joints[k], g[k], gw);
    }
  }
  out.hop = 0;
  out.breath = 0;

  // poseedor -> dribble encima
  const nearest = f >= 0.5 ? b : a;
  const holder = nearest.ball?.holder_track_id === trackId;
  let ball: SampledPlayer["ball"] = null;
  if (holder) {
    const o = overlayDribble(out, tt);
    out = o.joints;
    ball = o.ball;
  }

  return {
    x: lerp(A.x, B.x),
    y: lerp(A.y, B.y),
    heading: wrapAngle(lerpAngle(A.heading_rad, B.heading_rad, f)),
    speedKmh,
    airborneInfoM: airborneM,
    joints: out,
    ball,
    holder,
    poseConfidence: conf,
    gaitWeight: gw,
  };
}
