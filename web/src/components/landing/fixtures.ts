// Datos de ejemplo de la landing: salen de las fixtures del repo (no son estadísticas reales de nadie).
import { AvatarSpecSchema, SessionMetricsSchema } from "@/lib/contracts";
import { CourtSceneSchema } from "@/lib/contracts/court_scene";
import spec from "../../../../worker/tests/fixtures/avatar_spec.json";
import metrics from "../../../../worker/tests/fixtures/session_metrics.json";
import scene from "@/components/court3d/fixtures/court_scene_small.json";

export const EXAMPLE_SPEC = AvatarSpecSchema.parse(spec);
export const EXAMPLE_METRICS = SessionMetricsSchema.parse(metrics);
export const EXAMPLE_SCENE = CourtSceneSchema.parse(scene);
/** Resumen de ejemplo real: `/s/<id>?fixture=1` lee las fixtures del worker. */
export const EXAMPLE_HREF = "/s/ejemplo?fixture=1";
