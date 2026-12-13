/**
 * Contrato `court_scene` (cancha virtual de la TV). Fuente de verdad: `contracts/court_scene.schema.json`.
 * Ejes en metros: x a lo largo de la cancha (0-28), y a lo ancho (0-15), origen en la esquina de la línea de fondo
 * local; z es la altura. Todo dato es una estimación por visión.
 */
import { z } from "zod";
// index.ts reexporta este módulo: import circular, por eso AvatarSpecSchema se resuelve perezosamente.
import { AvatarSpecSchema } from "./index";

const unit = z.number().min(0).max(1);
const nonNeg = z.number().min(0);
const nonNegInt = z.number().int().min(0);
const courtX = z.number().min(0).max(28);
const courtY = z.number().min(0).max(15);
const angle = z.number().min(-Math.PI).max(Math.PI);
/** Desplazamiento vertical de la raíz, en metros (no es un ángulo). */
const rootOffset = z.number().min(-1).max(1);

/** Claves de `Joints` (poses.ts) menos `breath` y `hop`. */
export const COURT_POSE_KEYS = [
  "yaw",
  "spineFwd",
  "spineTwist",
  "headFwd",
  "headYaw",
  "headTilt",
  "shLFwd",
  "shLAbd",
  "elL",
  "shRFwd",
  "shRAbd",
  "elR",
  "hipLFwd",
  "hipLAbd",
  "kneeL",
  "hipRFwd",
  "hipRAbd",
  "kneeR",
  "rootY",
] as const;
export type CourtPoseKey = (typeof COURT_POSE_KEYS)[number];

export const CourtPoseSchema = z.strictObject({
  yaw: angle,
  spineFwd: angle,
  spineTwist: angle,
  headFwd: angle,
  headYaw: angle,
  headTilt: angle,
  shLFwd: angle,
  shLAbd: angle,
  elL: angle,
  shRFwd: angle,
  shRAbd: angle,
  elR: angle,
  hipLFwd: angle,
  hipLAbd: angle,
  kneeL: angle,
  hipRFwd: angle,
  hipRAbd: angle,
  kneeR: angle,
  rootY: rootOffset,
});
export type CourtPose = z.infer<typeof CourtPoseSchema>;

export const ScenePlayerSchema = z.strictObject({
  track_id: nonNegInt,
  player_code: z.string().nullable(),
  display_name: z.string().nullable(),
  is_registered: z.boolean(),
  avatar_spec: z.lazy(() => AvatarSpecSchema),
  color_confidence: unit,
});
export type ScenePlayer = z.infer<typeof ScenePlayerSchema>;

export const FramePlayerSchema = z.strictObject({
  track_id: nonNegInt,
  x: courtX,
  y: courtY,
  heading_rad: angle,
  speed_kmh: nonNeg,
  airborne_m: nonNeg,
  pose: CourtPoseSchema,
});

export const SceneBallSchema = z.strictObject({
  x: courtX,
  y: courtY,
  z: nonNeg,
  holder_track_id: nonNegInt.nullable(),
});

export const SceneFrameSchema = z.strictObject({
  t: nonNeg,
  players: z.array(FramePlayerSchema),
  ball: SceneBallSchema.nullable(),
});
export type SceneFrame = z.infer<typeof SceneFrameSchema>;

export const SceneTotalSchema = z.strictObject({
  track_id: nonNegInt,
  distance_m: nonNeg,
  top_speed_kmh: nonNeg,
  avg_speed_kmh: nonNeg,
  sprints: nonNegInt,
  touches: nonNegInt,
});

export const CourtSceneSchema = z.strictObject({
  court_id: z.string().min(1),
  session_id: z.string().nullable(),
  mode: z.enum(["replay", "live"]),
  fps: z.literal(10),
  duration_s: nonNeg,
  half_court: z.boolean(),
  estimated: z.literal(true),
  method_notes: z.string().min(1),
  players: z.array(ScenePlayerSchema),
  frames: z.array(SceneFrameSchema),
  totals: z.array(SceneTotalSchema),
});
export type CourtScene = z.infer<typeof CourtSceneSchema>;

export const CourtSceneChunkSchema = z.strictObject({
  seq: nonNegInt,
  t0: nonNeg,
  frames: z.array(SceneFrameSchema).min(1),
  players: z.array(ScenePlayerSchema).optional(),
  totals: z.array(SceneTotalSchema).optional(),
  half_court: z.boolean().optional(),
});
export type CourtSceneChunk = z.infer<typeof CourtSceneChunkSchema>;
