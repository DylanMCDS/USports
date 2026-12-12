import { CourtSceneSchema } from "@/lib/contracts/court_scene";
import scene from "@/components/court3d/fixtures/court_scene_small.json";

/** Escena de ejemplo (fixture del repo) para la cancha virtual de la landing. */
export const EXAMPLE_SCENE = CourtSceneSchema.parse(scene);
