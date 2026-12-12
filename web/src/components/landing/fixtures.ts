// Datos de ejemplo de la landing: salen de las mismas fixtures del worker que usa `/s/<id>?fixture=1`
// (no son estadísticas reales de nadie y se rotulan como ejemplo en pantalla).
import { AvatarSpecSchema, type AvatarSpec, type SessionMetrics } from "@/lib/contracts";
import { loadSummary } from "@/components/summary/data";
import fallbackSpec from "@/components/avatar/fixtures/default.json";

import { EXAMPLE_HREF, EXAMPLE_ID } from "./links";

export type LandingExample = { spec: AvatarSpec; name: string; playerCode: string | null; metrics: SessionMetrics | null };

export async function loadExample(): Promise<LandingExample> {
  const data = await loadSummary(EXAMPLE_ID, true);
  return {
    spec: data?.player.avatarSpec ?? AvatarSpecSchema.parse(fallbackSpec),
    name: data?.player.displayName ?? "Jugador",
    playerCode: data?.player.playerCode ?? null,
    metrics: data?.metrics ?? null,
  };
}
