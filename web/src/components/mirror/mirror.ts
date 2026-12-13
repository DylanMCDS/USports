/** Espejo: la pose de la persona → la del avatar que la mira de frente, y su lugar en la cancha virtual. */
import { COURT_POSE_KEYS, type CourtPoseKey } from "@/lib/contracts/court_scene";
import { hipHeight, JOINT_KEYS, type Joints } from "@/components/avatar/poses";
import { COURT } from "@/components/court3d/geometry";
import type { LiftedPose } from "./lift";

/**
 * Escenario: los avatares se paran cerca de la línea de tiro libre y miran hacia +x, donde está la cámara de la
 * escena (mirando hacia -x). Por eso la derecha de la pantalla es -z.
 */
export const STAGE = {
  /** x de la fila de avatares para una persona a la distancia de referencia */
  lineX: 5.8,
  xMin: 3.2,
  xMax: 9.5,
  /** metros de cancha que cubre el ancho de la imagen */
  span: 11,
  zMargin: 1.2,
  /** metros por cada factor e de tamaño (más grande en la imagen = más cerca de la cámara) */
  depthGain: 3.5,
  /** escala (alto de imagen por metro) de una persona de cuerpo entero a 2-3 m de una webcam */
  refScale: 0.42,
  camera: { position: [16.5, 2.4, COURT.width / 2] as const, target: [4.6, 1.0, COURT.width / 2] as const, fov: 36 },
  /** el personaje mira a +Z por defecto: lo giramos para que mire a +X, hacia la cámara */
  facing: Math.PI / 2,
};

const SWAP: [CourtPoseKey, CourtPoseKey][] = [
  ["shLFwd", "shRFwd"],
  ["shLAbd", "shRAbd"],
  ["elL", "elR"],
  ["hipLFwd", "hipRFwd"],
  ["hipLAbd", "hipRAbd"],
  ["kneeL", "kneeR"],
];
const FLIP: CourtPoseKey[] = ["yaw", "spineTwist", "headYaw", "headTilt"];

/**
 * Como en un espejo: lo que la persona hace con su mano derecha lo hace el avatar del mismo lado de la pantalla, y el
 * avatar la mira de frente, así que es SU mano izquierda. Los giros (yaw, torsión, cabeza) cambian de sentido.
 */
export function mirrorPose(p: LiftedPose): LiftedPose {
  const m = { ...p };
  for (const [a, b] of SWAP) {
    m[a] = p[b];
    m[b] = p[a];
  }
  for (const k of FLIP) m[k] = p[k] === 0 ? 0 : -p[k];
  return m;
}

/** Pose levantada → `Joints` completos para `Character.setJoints` (como `toJoints` de driven.ts: rootY absoluto). */
export function toJoints(p: LiftedPose): Joints {
  const j = Object.fromEntries(JOINT_KEYS.map((k) => [k, 0])) as unknown as Joints;
  for (const k of COURT_POSE_KEYS) j[k] = p[k];
  j.rootY = (hipHeight(p.hipLFwd, p.kneeL) + hipHeight(p.hipRFwd, p.kneeR)) / 2 + p.rootY;
  return j;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * Lugar en la cancha de una persona: `screenX` es su x en la imagen ya en espejo (0 = izquierda de la pantalla) y
 * `size` su escala relativa a `STAGE.refScale` (1 = distancia de referencia).
 */
export function placeOnCourt(screenX: number, size: number): { x: number; z: number } {
  const zc = COURT.width / 2;
  const z = clamp(zc - (screenX - 0.5) * STAGE.span, STAGE.zMargin, COURT.width - STAGE.zMargin);
  const x = clamp(STAGE.lineX + STAGE.depthGain * Math.log(Math.max(size, 1e-3)), STAGE.xMin, STAGE.xMax);
  return { x, z };
}
