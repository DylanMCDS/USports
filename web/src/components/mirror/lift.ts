/**
 * Puerto de `lift` de worker/usports/pose_lift.py (CS-021): COCO-17 2D → ángulos de `Joints` (claves de `CourtPose`).
 * Mismas longitudes de hueso, rangos, EMA y `rootY` en metros, para que el espejo y la TV muevan igual al avatar.
 * Paridad comprobada contra Python en `fixtures/lift_parity.json` (ver `gen_lift_parity.py`).
 */
import { COURT_POSE_KEYS, type CourtPoseKey } from "@/lib/contracts/court_scene";
import type { Coco17 } from "./landmarks";

export type LiftedPose = Record<CourtPoseKey, number>;

const THIGH = 0.45;
const SHIN = 0.43;
const ANKLE = 0.085;
const TORSO = 0.5;
const UPPER = 0.3;
const FORE = 0.27;
export const MIN_CONF = 0.3;
const SMOOTH_ALPHA = 0.6; // peso de la medida nueva en el EMA
export const STAND_HIP_M = THIGH + SHIN + ANKLE;

/** Pose de reposo (la `base()` de poses.ts) para lo que nunca se vio. */
export const REST: LiftedPose = {
  ...(Object.fromEntries(COURT_POSE_KEYS.map((k) => [k, 0])) as LiftedPose),
  shLAbd: 0.1,
  shRAbd: 0.1,
  elL: 0.2,
  elR: 0.2,
  hipLAbd: 0.04,
  hipRAbd: 0.04,
};

const PI = Math.PI;
const RANGES: Partial<Record<CourtPoseKey, [number, number]>> = {
  yaw: [-0.8, 0.8],
  spineFwd: [-0.3, 1.2],
  spineTwist: [-0.8, 0.8],
  headFwd: [-0.6, 0.7],
  headYaw: [-1.2, 1.2],
  headTilt: [-0.5, 0.5],
  shLFwd: [-1.0, PI],
  shRFwd: [-1.0, PI],
  shLAbd: [-0.3, PI],
  shRAbd: [-0.3, PI],
  elL: [0.0, 2.6],
  elR: [0.0, 2.6],
  hipLFwd: [-0.5, 1.9],
  hipRFwd: [-0.5, 1.9],
  hipLAbd: [-0.35, 0.9],
  hipRAbd: [-0.35, 0.9],
  kneeL: [0.0, 2.4],
  kneeR: [0.0, 2.4],
  rootY: [-1.0, 1.0],
};

type V2 = [number, number];
type V3 = [number, number, number];

const clip = (key: CourtPoseKey, v: number) => {
  const [lo, hi] = RANGES[key] ?? [-Infinity, Infinity];
  return Math.min(Math.max(v, lo), hi);
};

/** Igual que `hipHeight` de poses.ts (y `hip_height` del worker). */
const hipHeight = (hipFwd: number, knee: number) => THIGH * Math.cos(hipFwd) + SHIN * Math.cos(hipFwd - knee) + ANKLE;

/** Keypoints en unidades de alto de imagen (x * aspect, y corregida por la cámara alta); null si no es confiable. */
function frame(kp: Coco17, aspect: number, pitchCos: number): (V2 | null)[] {
  const c = Math.min(Math.max(pitchCos, 0.5), 1);
  const out: (V2 | null)[] = Array(17).fill(null);
  kp.slice(0, 17).forEach((k, i) => {
    if (k && k.length >= 3 && k[2] >= MIN_CONF) out[i] = [k[0] * aspect, k[1] / c];
  });
  return out;
}

const mid = (a: V2, b: V2): V2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a: V2, b: V2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const norm3 = (v: V3) => Math.hypot(v[0], v[1], v[2]);

/**
 * Vector (lateral, abajo, profundidad) en metros de un hueso de longitud real `length`. profundidad >= 0; con `flat`
 * es 0: la pose se lee solo en el plano de la imagen.
 */
function bone(a: V2, b: V2, length: number, s: number, flat = false): V3 {
  let lat = (b[0] - a[0]) / s;
  let down = (b[1] - a[1]) / s;
  let p = Math.hypot(lat, down);
  if (p > length) {
    lat = (lat * length) / p;
    down = (down * length) / p;
    p = length;
  }
  return [lat, down, flat ? 0 : Math.sqrt(Math.max(length * length - p * p, 0))];
}

function angle(u: V3, v: V3) {
  const n = norm3(u) * norm3(v);
  if (n < 1e-9) return 0;
  const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / n;
  return Math.acos(Math.min(Math.max(d, -1), 1));
}

/** (fwd, abd) del primer hueso de una extremidad: lateral positivo = hacia afuera del cuerpo. */
function limb(vec: V3, outSign: number): [number, number] {
  const lat = outSign * vec[0];
  const down = vec[1];
  const depth = vec[2];
  const sag = Math.hypot(depth, down);
  // Con el hueso casi horizontal hacia el costado, el plano sagital no está definido: fwd se desvanece a 0.
  const w = sag > 0 ? Math.min(1, sag / (0.3 * norm3(vec) + 1e-9)) : 0;
  return [Math.atan2(depth, down) * w, Math.atan2(lat, sag)];
}

/** Escala (alto de imagen por metro) desde los 3 huesos menos escorzados; null si no hay huesos visibles. */
function scaleOf(p: (V2 | null)[]): number | null {
  const bones: [number, number, number][] = [
    [5, 7, UPPER], [7, 9, FORE], [6, 8, UPPER], [8, 10, FORE],
    [11, 13, THIGH], [13, 15, SHIN], [12, 14, THIGH], [14, 16, SHIN],
  ];
  const ratios: number[] = [];
  for (const [a, b, len] of bones) if (p[a] && p[b]) ratios.push(dist(p[a]!, p[b]!) / len);
  if (p[5] && p[6] && p[11] && p[12]) ratios.push(dist(mid(p[5], p[6]), mid(p[11], p[12])) / TORSO);
  const r = ratios.filter((x) => x > 1e-6).sort((a, b) => a - b);
  if (!r.length) return null;
  const top = r.slice(-3);
  return top.reduce((s, x) => s + x, 0) / top.length;
}

/** Escala de la persona (alto de imagen por metro): crece al acercarse a la cámara. */
export function liftScale(kp: Coco17, aspect = 16 / 9) {
  return scaleOf(frame(kp, aspect, 1));
}

/**
 * COCO-17 normalizado → ángulos de `Joints` (claves de `CourtPose`). `prev` = pose anterior de la misma persona:
 * suaviza y la conserva donde el keypoint no es confiable. `flat`: sin profundidad adivinada (el espejo); el worker no
 * la usa, así que la paridad con Python es sin `flat`.
 */
export function lift(
  kp: Coco17 | null,
  prev: LiftedPose | null,
  { aspect = 16 / 9, pitchCos = 1, flat = false }: { aspect?: number; pitchCos?: number; flat?: boolean } = {},
): LiftedPose {
  const smooth = !!prev && Object.keys(prev).length > 0;
  const base: LiftedPose = { ...REST };
  if (prev) for (const k of COURT_POSE_KEYS) if (k in prev) base[k] = prev[k];
  const out: LiftedPose = { ...base };
  if (!kp || kp.length === 0) return out;
  const p = frame(kp, aspect, pitchCos);
  const s = scaleOf(p);
  if (s === null) return out;
  const ok = (...idx: number[]) => idx.every((i) => p[i] !== null);
  const pt = (i: number) => p[i]!;

  const put = (key: CourtPoseKey, value: number) => {
    const v = clip(key, value);
    out[key] = clip(key, smooth ? base[key] + SMOOTH_ALPHA * (v - base[key]) : v);
  };

  const outSign: Partial<Record<"L" | "R", number>> = {};
  if (ok(5, 6)) {
    const mx = (pt(5)[0] + pt(6)[0]) / 2;
    outSign.L = pt(5)[0] >= mx ? 1 : -1;
    outSign.R = pt(6)[0] >= mx ? 1 : -1;
  }
  for (const [side, sh, el, wr] of [["L", 5, 7, 9], ["R", 6, 8, 10]] as const) {
    if (outSign[side] !== undefined && ok(sh, el, wr)) {
      const up = bone(pt(sh), pt(el), UPPER, s, flat);
      const fore = bone(pt(el), pt(wr), FORE, s, flat);
      const [fwd, abd] = limb(up, outSign[side]!);
      put(`sh${side}Fwd`, fwd);
      put(`sh${side}Abd`, abd);
      put(`el${side}`, angle(up, fore));
    }
  }

  let legsOk = 0;
  const hipSign: Partial<Record<"L" | "R", number>> = {};
  if (ok(11, 12)) {
    const mx = (pt(11)[0] + pt(12)[0]) / 2;
    hipSign.L = pt(11)[0] >= mx ? 1 : -1;
    hipSign.R = pt(12)[0] >= mx ? 1 : -1;
  }
  for (const [side, hp, kn, an] of [["L", 11, 13, 15], ["R", 12, 14, 16]] as const) {
    if (hipSign[side] !== undefined && ok(hp, kn, an)) {
      const th = bone(pt(hp), pt(kn), THIGH, s, flat);
      const sh = bone(pt(kn), pt(an), SHIN, s, flat);
      const [fwd, abd] = limb(th, hipSign[side]!);
      put(`hip${side}Fwd`, fwd);
      put(`hip${side}Abd`, abd);
      put(`knee${side}`, angle(th, sh));
      legsOk++;
    }
  }
  if (legsOk === 2) {
    put("rootY", (hipHeight(out.hipLFwd, out.kneeL) + hipHeight(out.hipRFwd, out.kneeR)) / 2 - STAND_HIP_M);
  }

  if (ok(5, 6, 11, 12)) {
    const tv = bone(mid(pt(11), pt(12)), mid(pt(5), pt(6)), TORSO, s, flat); // de la cadera al hombro: "abajo" es negativo
    put("spineFwd", Math.atan2(tv[2], -tv[1]));
    const shV: V2 = [pt(6)[0] - pt(5)[0], pt(6)[1] - pt(5)[1]];
    const hpV: V2 = [pt(12)[0] - pt(11)[0], pt(12)[1] - pt(11)[1]];
    const ang = (v: V2) => (v[0] >= 0 ? Math.atan2(v[1], v[0]) : Math.atan2(-v[1], -v[0]));
    put("spineTwist", ang(shV) - ang(hpV)); // torsión aproximada: giro relativo hombros-caderas visto en imagen
  }

  if (ok(0, 1, 2, 3, 4)) {
    const ears = mid(pt(3), pt(4));
    const eyes = mid(pt(1), pt(2));
    const nose = pt(0);
    const earD = Math.max(Math.abs(pt(4)[0] - pt(3)[0]), 1e-6);
    put("headFwd", Math.atan2(eyes[1] - ears[1] + 0.25 * earD, earD));
    put("headYaw", Math.asin(Math.min(Math.max((nose[0] - ears[0]) / (earD / 2), -1), 1)));
    const e: V2 = pt(4)[0] >= pt(3)[0] ? [pt(4)[0] - pt(3)[0], pt(4)[1] - pt(3)[1]] : [pt(3)[0] - pt(4)[0], pt(3)[1] - pt(4)[1]];
    put("headTilt", Math.atan2(e[1], e[0]));
  }
  return out;
}
