/**
 * Poses procedurales (puras, sin three). Convención: los ángulos "fwd" son positivos
 * hacia adelante (+z, hacia donde mira el personaje); "abd" positivo = hacia afuera.
 */
export type Pose = "idle" | "dribble" | "celebrate";

export const DIM = { thigh: 0.45, shin: 0.43, ankle: 0.085, torso: 0.5, ballR: 0.12 };
export const ARM = { upper: 0.3, fore: 0.27, hand: 0.07 };

/**
 * Medidas cinemáticas de un cuerpo (CS-078). El contrato de pose (`DIM`, `hipHeight`, el `rootY` del worker) sigue
 * siendo humano; cada cuerpo solo cambia cómo se dibuja y cómo apunta el IK de brazo.
 */
export interface Rig {
  thigh: number;
  shin: number;
  ankle: number;
  /** de la pelvis al hombro (m) */
  torso: number;
  upper: number;
  fore: number;
  /** de la muñeca a la punta de la mano */
  hand: number;
  /** x del hombro respecto al centro (m) */
  shoulderX: number;
  /** altura del balón en el apex (m) */
  apex: number;
  /** festejo en V: flexión y abducción del hombro, flexión del codo */
  vee: { fwd: number; abd: number; elbow: number };
}

/** Los valores de siempre: el rig por defecto de `poseTarget`, `solveArm` y `hipHeight`. */
export const HUMAN_RIG: Rig = {
  thigh: DIM.thigh,
  shin: DIM.shin,
  ankle: DIM.ankle,
  torso: DIM.torso,
  upper: ARM.upper,
  fore: ARM.fore,
  hand: ARM.hand,
  shoulderX: 0.215 * 0.99 + 0.045,
  apex: 0.86,
  vee: { fwd: 2.75, abd: -0.2, elbow: 0.35 },
};

/** razón de largo de pierna del rig contra la humana */
export const legRatio = (rig: Rig) => (rig.thigh + rig.shin) / (DIM.thigh + DIM.shin);

/**
 * Altura de la pelvis de un rig para unos joints: la cadera del rig con esos ángulos más el desplazamiento
 * vertical humano (`rootY` − cadera humana, que trae el salto o lo que mande el worker) por la razón de pierna.
 */
export function pelvisHeight(j: Joints, rig: Rig = HUMAN_RIG) {
  const mine = (hipHeight(j.hipLFwd, j.kneeL, rig) + hipHeight(j.hipRFwd, j.kneeR, rig)) / 2;
  const human = (hipHeight(j.hipLFwd, j.kneeL) + hipHeight(j.hipRFwd, j.kneeR)) / 2;
  return mine + (j.rootY - human) * legRatio(rig);
}

export interface Joints {
  hop: number;
  yaw: number;
  breath: number;
  spineFwd: number;
  spineTwist: number;
  headFwd: number;
  headYaw: number;
  headTilt: number;
  shLFwd: number;
  shLAbd: number;
  elL: number;
  shRFwd: number;
  shRAbd: number;
  elR: number;
  hipLFwd: number;
  hipLAbd: number;
  kneeL: number;
  hipRFwd: number;
  hipRAbd: number;
  kneeR: number;
  rootY: number;
}
export type JointKey = keyof Joints;
export const JOINT_KEYS = Object.keys({
  hop: 0, yaw: 0, breath: 0, spineFwd: 0, spineTwist: 0, headFwd: 0, headYaw: 0, headTilt: 0,
  shLFwd: 0, shLAbd: 0, elL: 0, shRFwd: 0, shRAbd: 0, elR: 0,
  hipLFwd: 0, hipLAbd: 0, kneeL: 0, hipRFwd: 0, hipRAbd: 0, kneeR: 0, rootY: 0,
} satisfies Joints) as JointKey[];

/** Altura de la cadera para que el pie quede en el suelo con esa flexión. */
export function hipHeight(hipFwd: number, knee: number, rig: Rig = HUMAN_RIG) {
  return rig.thigh * Math.cos(hipFwd) + rig.shin * Math.cos(hipFwd - knee) + rig.ankle;
}

/**
 * IK de 2 eslabones en el plano sagital. (z adelante, y arriba) relativo al hombro.
 * Devuelve ángulos fwd del hombro y flexión del codo.
 */
export function solveArm(z: number, y: number, rig: Rig = HUMAN_RIG) {
  const l1 = rig.upper;
  const l2 = rig.fore + rig.hand;
  const d = Math.min(Math.hypot(z, y), l1 + l2 - 1e-4);
  const cosB = (d * d - l1 * l1 - l2 * l2) / (2 * l1 * l2);
  const elbow = Math.acos(Math.max(-1, Math.min(1, cosB)));
  const dir = Math.atan2(z, -y);
  const shoulder = dir - Math.atan2(l2 * Math.sin(elbow), l1 + l2 * Math.cos(elbow));
  return { shoulder, elbow };
}

export interface PoseTarget {
  joints: Joints;
  /** posición del balón en el espacio del personaje, null si no hay */
  ball: { x: number; y: number; z: number } | null;
}

const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const DRIBBLE_PERIOD = 0.66;
const BALL = { x: -0.36, z: 0.36, apex: 0.86 };

function base(): Joints {
  return {
    hop: 0, yaw: 0, breath: 0, spineFwd: 0, spineTwist: 0, headFwd: 0, headYaw: 0, headTilt: 0,
    shLFwd: 0, shLAbd: 0.1, elL: 0.2, shRFwd: 0, shRAbd: 0.1, elR: 0.2,
    hipLFwd: 0, hipLAbd: 0.04, kneeL: 0, hipRFwd: 0, hipRAbd: 0.04, kneeR: 0, rootY: 0,
  };
}

function finish(j: Joints) {
  const hl = hipHeight(j.hipLFwd, j.kneeL);
  const hr = hipHeight(j.hipRFwd, j.kneeR);
  j.rootY = (hl + hr) / 2 + j.hop;
  return j;
}

export function poseTarget(pose: Pose, t: number, rig: Rig = HUMAN_RIG): PoseTarget {
  const j = base();
  if (pose === "idle") {
    const b = Math.sin((t * TAU) / 3.4);
    j.breath = b;
    const sway = Math.sin((t * TAU) / 5.5);
    j.yaw = 0.05 * sway;
    j.spineFwd = 0.05 + 0.012 * b;
    j.spineTwist = -0.04 * sway;
    j.headFwd = -0.03 - 0.01 * b;
    j.headYaw = 0.12 * Math.sin((t * TAU) / 7.3);
    j.headTilt = 0.03 * sway;
    j.shLFwd = 0.06 + 0.02 * b;
    j.shRFwd = -0.04 - 0.02 * b;
    j.shLAbd = 0.14 + 0.01 * b;
    j.shRAbd = 0.14 + 0.01 * b;
    j.elL = 0.28;
    j.elR = 0.3;
    j.hipLFwd = 0.07;
    j.hipRFwd = 0.05;
    j.kneeL = 0.16;
    j.kneeR = 0.12;
    j.hipLAbd = 0.07 + 0.015 * sway;
    j.hipRAbd = 0.07 - 0.015 * sway;
    return { joints: finish(j), ball: null };
  }
  if (pose === "dribble") {
    const ph = (t / DRIBBLE_PERIOD) % 1;
    const bounce = 4 * ph * (1 - ph); // 0 en el suelo, 1 en la mano
    j.spineFwd = 0.3 + 0.015 * Math.sin(ph * TAU);
    j.spineTwist = 0.1;
    j.yaw = 0.18;
    j.hipLFwd = 0.55;
    j.hipRFwd = 0.5;
    j.kneeL = 0.9;
    j.kneeR = 0.85;
    j.hipLAbd = 0.14;
    j.hipRAbd = 0.14;
    j.headFwd = -0.22;
    j.headYaw = -0.05;
    j.hop = 0.012 * Math.sin(ph * TAU * 2);
    // brazo izquierdo de guardia
    j.shLFwd = 0.55;
    j.shLAbd = 0.5;
    j.elL = 1.0;
    // brazo derecho (x negativo) sigue al balón
    const hipH = (hipHeight(j.hipLFwd, j.kneeL, rig) + hipHeight(j.hipRFwd, j.kneeR, rig)) / 2;
    const shY = hipH + rig.torso * Math.cos(j.spineFwd);
    const shZ = rig.torso * Math.sin(j.spineFwd);
    const apex = BALL.apex * (rig.apex / HUMAN_RIG.apex);
    const ballY = DIM.ballR + (apex - DIM.ballR) * bounce;
    const ballTop = ballY + DIM.ballR;
    const follow = smooth(0.45, 0.9, bounce);
    const handY = (apex + DIM.ballR - 0.14) * (1 - follow) + ballTop * follow;
    if (rig === HUMAN_RIG) {
      // valores de siempre (los fija existing_poses_unchanged)
      const arm = solveArm(BALL.z - shZ, handY - shY);
      j.shRFwd = arm.shoulder - j.spineFwd;
      j.elR = arm.elbow;
      j.shRAbd = 0.16;
    } else {
      // IK exacto en el marco de la columna: hombro con inclinación y torsión, el objetivo se lleva a ese marco y el
      // brazo se abre (abd) lo justo en x; el IK de 2 eslabones resuelve el resto en el plano sagital.
      const ls = j.spineFwd;
      const tw = j.spineTwist;
      const x1 = -rig.shoulderX;
      const y1 = rig.torso * Math.cos(ls);
      const z1 = rig.torso * Math.sin(ls);
      const sx = x1 * Math.cos(tw) + z1 * Math.sin(tw);
      const sz = -x1 * Math.sin(tw) + z1 * Math.cos(tw);
      const vx = BALL.x - sx;
      const vy = handY - (hipH + y1);
      const vz = BALL.z - sz;
      const x2 = vx * Math.cos(tw) - vz * Math.sin(tw);
      const z2 = vx * Math.sin(tw) + vz * Math.cos(tw);
      const y3 = vy * Math.cos(ls) + z2 * Math.sin(ls);
      const z3 = -vy * Math.sin(ls) + z2 * Math.cos(ls);
      const abd = Math.atan2(Math.abs(x2), -y3);
      const arm = solveArm(z3, -Math.hypot(x2, y3), rig);
      j.shRFwd = arm.shoulder - 2 * ls;
      j.elR = arm.elbow;
      j.shRAbd = x2 <= 0 ? abd : -abd;
    }
    return { joints: finish(j), ball: { x: BALL.x, y: ballY, z: BALL.z } };
  }
  // celebrate
  const f = 1.7;
  const u = Math.abs(Math.sin(Math.PI * f * t));
  const w = Math.sin(TAU * f * t);
  j.hop = 0.13 * u;
  j.breath = 0.6 * w;
  j.spineFwd = -0.12 + 0.05 * (1 - u);
  j.yaw = 0.3 * Math.sin((t * TAU) / 2.4);
  j.headFwd = 0.2;
  j.headTilt = 0.08 * w;
  j.shLFwd = rig.vee.fwd + 0.18 * w;
  j.shRFwd = rig.vee.fwd - 0.18 * w;
  j.shLAbd = rig.vee.abd;
  j.shRAbd = rig.vee.abd;
  j.elL = rig.vee.elbow;
  j.elR = rig.vee.elbow;
  const crouch = 1 - u;
  j.hipLFwd = 0.05 + 0.4 * crouch;
  j.hipRFwd = 0.05 + 0.4 * crouch;
  j.kneeL = 0.1 + 0.8 * crouch;
  j.kneeR = 0.1 + 0.8 * crouch;
  j.hipLAbd = 0.1;
  j.hipRAbd = 0.1;
  return { joints: finish(j), ball: null };
}

/** Suavizado exponencial hacia el objetivo (independiente del framerate). */
export function blendJoints(cur: Joints, target: Joints, dt: number, rate = 9) {
  const k = 1 - Math.exp(-rate * dt);
  for (const key of JOINT_KEYS) cur[key] += (target[key] - cur[key]) * k;
}

// ---------------------------------------------------------------------------
// Marcha procedural (CS-023). Solo se usa en modo driven cuando la pose de la
// escena es pobre; no cambia idle|dribble|celebrate.
// ---------------------------------------------------------------------------

/**
 * Umbrales de velocidad (km/h) de la marcha. Entre `walkMax` y `jogMax` se trota y por encima se corre;
 * las transiciones se mezclan en una banda de `GAIT.blend` km/h centrada en cada umbral.
 */
export const GAIT = { standMax: 1, walkMax: 6.5, jogMax: 13, blend: 2 };

interface GaitSpec {
  /** ciclos completos (paso izq + der) por segundo */
  freq: number;
  hip: number;
  kneeBase: number;
  kneeAmp: number;
  arm: number;
  elbow: number;
  lean: number;
  bob: number;
}
const GAITS: Record<"walk" | "jog" | "run", GaitSpec> = {
  walk: { freq: 0.9, hip: 0.35, kneeBase: 0.05, kneeAmp: 0.55, arm: 0.3, elbow: 0.3, lean: 0.04, bob: 0.012 },
  jog: { freq: 1.4, hip: 0.6, kneeBase: 0.25, kneeAmp: 0.95, arm: 0.55, elbow: 0.95, lean: 0.14, bob: 0.025 },
  run: { freq: 1.8, hip: 0.85, kneeBase: 0.35, kneeAmp: 1.3, arm: 0.85, elbow: 1.25, lean: 0.28, bob: 0.04 },
};

function gaitJoints(g: GaitSpec, t: number): Joints {
  const j = base();
  const ph = t * g.freq * TAU;
  const s = Math.sin(ph);
  const c = Math.cos(ph);
  j.hipLFwd = g.hip * s;
  j.hipRFwd = -g.hip * s;
  j.kneeL = g.kneeBase + g.kneeAmp * Math.max(0, c);
  j.kneeR = g.kneeBase + g.kneeAmp * Math.max(0, -c);
  j.shLFwd = -g.arm * s;
  j.shRFwd = g.arm * s;
  j.elL = 0.2 + g.elbow * (0.7 + 0.3 * s);
  j.elR = 0.2 + g.elbow * (0.7 - 0.3 * s);
  j.spineFwd = g.lean;
  j.spineTwist = 0.12 * g.arm * s;
  j.headFwd = -g.lean * 0.5;
  j.hop = g.bob * Math.cos(2 * ph);
  return finish(j);
}

/** Pose de marcha (caminar, trotar o correr) para una velocidad en km/h; pura en (speed, t). */
export function gaitTarget(speedKmh: number, t: number): Joints {
  const w = (edge: number) => smooth(edge - GAIT.blend / 2, edge + GAIT.blend / 2, speedKmh);
  const toJog = w(GAIT.walkMax);
  const toRun = w(GAIT.jogMax);
  const walk = gaitJoints(GAITS.walk, t);
  const jog = gaitJoints(GAITS.jog, t);
  const run = gaitJoints(GAITS.run, t);
  const out = base();
  for (const k of JOINT_KEYS) {
    const a = walk[k] + (jog[k] - walk[k]) * toJog;
    out[k] = a + (run[k] - a) * toRun;
  }
  return out;
}
