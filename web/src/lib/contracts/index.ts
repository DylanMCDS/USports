/**
 * Esquemas zod de los contratos de datos.
 * Fuente de verdad: `contracts/*.schema.json` (raíz del repo). Mantén ambos en sincronía;
 * `src/lib/contracts.test.ts` y `worker/tests/test_contracts.py` validan las mismas fixtures.
 */
import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);
const nonNeg = z.number().min(0);
const nonNegInt = z.number().int().min(0);
const bbox = z.array(unit).length(4);

// --- AvatarSpec ---
export const HAIR_STYLES = ["short", "buzz", "curly", "long", "braids", "bald", "ponytail"] as const;
export const TOP_TYPES = ["jersey", "tshirt", "tank", "hoodie", "longsleeve"] as const;
export const BOTTOM_TYPES = ["shorts", "pants", "joggers"] as const;
export const ACCESSORIES = ["headband", "wristband", "arm_sleeve", "knee_sleeve", "cap", "glasses", "chain"] as const;
export const BUILDS = ["slim", "athletic", "broad"] as const;
/** Cuerpo del avatar (CS-077): lo elige el jugador, nunca Claude. Sin `body`, el renderer usa `blocky`. */
export const BODIES = ["blocky", "round"] as const;

export const AvatarSpecSchema = z.strictObject({
  skin_tone: hex,
  hair: z.strictObject({ style: z.enum(HAIR_STYLES), color: hex }),
  top: z.strictObject({
    type: z.enum(TOP_TYPES),
    primary: hex,
    secondary: hex,
    number: z.string().regex(/^[0-9]{1,2}$/).optional(),
    text: z.string().min(1).max(16).optional(),
  }),
  bottom: z.strictObject({ type: z.enum(BOTTOM_TYPES), color: hex, stripe: hex.optional() }),
  shoes: z.strictObject({ primary: hex, accent: hex }),
  accessories: z.array(z.enum(ACCESSORIES)).refine((a) => new Set(a).size === a.length, "accesorios repetidos"),
  build: z.enum(BUILDS),
  body: z.enum(BODIES).optional(),
  signature: z.string().min(3).max(80),
  confidence: unit,
});
export type AvatarSpec = z.infer<typeof AvatarSpecSchema>;

// --- Tracks ---
export const TracksSchema = z.strictObject({
  fps: z.number().positive(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  frames: z.array(
    z.strictObject({
      t: nonNeg,
      players: z.array(
        z.strictObject({
          track_id: nonNegInt,
          bbox,
          conf: unit,
          keypoints: z.array(z.array(unit).length(3)).length(17).optional(),
        }),
      ),
    }),
  ),
  ball: z.array(z.strictObject({ t: nonNeg, bbox })),
  target_track_ids: z.array(nonNegInt),
});
export type Tracks = z.infer<typeof TracksSchema>;

// --- SessionMetrics ---
export const SessionMetricsSchema = z.strictObject({
  duration_s: nonNeg,
  on_court_s: nonNeg,
  distance_m: nonNeg,
  top_speed_kmh: nonNeg.nullable(), // null = no medido, nunca 0
  avg_speed_kmh: nonNeg,
  sprints: nonNegInt,
  jumps: nonNegInt.nullable(),
  max_jump_cm: nonNeg.nullable(),
  shots_estimated: nonNegInt.nullable(),
  intensity_series: z.array(z.strictObject({ t: nonNeg, speed_kmh: nonNeg })),
  heatmap: z.strictObject({ cols: z.literal(14), rows: z.literal(8), values: z.array(unit).length(112) }),
  zones: z.strictObject({ paint: unit, midrange: unit, three: unit }),
  estimated: z.literal(true),
  method_notes: z.string().min(1),
});
export type SessionMetrics = z.infer<typeof SessionMetricsSchema>;

// --- Highlight ---
export const HIGHLIGHT_KINDS = ["sprint", "jump", "shot", "hustle"] as const;
export const HighlightSchema = z.strictObject({
  kind: z.enum(HIGHLIGHT_KINDS),
  start_s: nonNeg,
  end_s: nonNeg,
  clip_path: z.string().min(1),
  reel_path: z.string().nullable(),
  caption: z.string().min(1).max(90),
  score: unit,
});
export type Highlight = z.infer<typeof HighlightSchema>;

// --- Recap ---
export const RecapSchema = z.strictObject({
  title: z.string().min(1).max(60),
  headline: z.string().min(1).max(140),
  bullets: z.array(z.string().min(1).max(160)).length(3),
  badges: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9_]+$/),
        label: z.string().min(1).max(30),
        emoji_free_icon: z.string().regex(/^[a-z0-9_-]+$/),
      }),
    )
    .max(4),
  coach_tip: z.string().min(1).max(200),
});
export type Recap = z.infer<typeof RecapSchema>;

// --- Calibration ---
export const CourtCalibrationSchema = z.strictObject({
  corners: z.array(z.strictObject({ x: unit, y: unit })).length(4),
  width_m: z.number().positive(),
  length_m: z.number().positive(),
  placeholder: z.boolean().optional(),
});
export type CourtCalibration = z.infer<typeof CourtCalibrationSchema>;

export const SESSION_STATUSES = ["checked_in", "recording", "processing", "ready", "failed"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export { claudeSchema } from "./claude-schema";
export * from "./court_scene";
