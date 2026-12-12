import { CourtSceneSchema } from "@/lib/contracts/court_scene";
import scene from "@/components/court3d/fixtures/court_scene_small.json";

const parsed = CourtSceneSchema.parse(scene);

/** Escena de ejemplo (fixture del repo); sin códigos de jugador, para que la cancha rotule «Jugador N». */
export const EXAMPLE_SCENE = { ...parsed, players: parsed.players.map((p) => ({ ...p, player_code: null, display_name: null })) };
