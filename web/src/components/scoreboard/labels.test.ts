import { describe, expect, it } from "vitest";
import type { CourtScene } from "@/lib/contracts/court_scene";
import { playerLabels } from "../court3d/labels";
import { playerLabel } from "./leaderboard";

const scene = {
  players: [
    { track_id: 23, player_code: null, display_name: null },
    { track_id: 7, player_code: "USP-0001", display_name: "Ana" },
    { track_id: 41, player_code: null, display_name: "Jugador 9" },
  ],
} as unknown as CourtScene;

describe("nombre visible", () => {
  it("scoreboard_and_3d_label_agree", () => {
    const threeD = playerLabels(scene.players);
    for (const p of scene.players) expect(playerLabel(scene, p.track_id)).toBe(threeD.get(p.track_id));
    expect(playerLabel(scene, 7)).toBe("USP-0001");
  });

  it("guest_without_display_name_never_shows_raw_track_id", () => {
    expect(playerLabel(scene, 23)).toBe("Jugador 1");
    // un track que está en los cuadros pero no en `players` tampoco muestra su id
    expect(playerLabel(scene, 58)).toBe("Jugador");
  });
});
