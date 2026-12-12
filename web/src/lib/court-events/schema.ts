/**
 * Eventos públicos de una cancha (CS-028). Los devuelve la función SQL `court_events(court_id, after_seq)`
 * de `supabase/migrations/0004_court_events.sql`, que se puede llamar con la anon key.
 * Los esquemas son estrictos: un payload con campos de más (selfie, video, ids de auth, tokens) se rechaza.
 */
import { z } from "zod";
import { AvatarSpecSchema } from "@/lib/contracts";

const base = {
  seq: z.number().int().positive(),
  court_id: z.string().min(1),
  player_code: z.string().regex(/^US-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/),
  alias: z.string(),
  at: z.string(),
};

export const PlayerJoinedSchema = z.strictObject({ ...base, kind: z.literal("player_joined") });

export const AvatarReadySchema = z.strictObject({
  ...base,
  kind: z.literal("avatar_ready"),
  avatar_spec: AvatarSpecSchema,
  /** Ruta dentro del bucket público `avatars`. */
  avatar_png_path: z.string().min(1),
});

export const PlayerOnCourtSchema = z.strictObject({ ...base, kind: z.literal("player_on_court") });

export const CourtEventSchema = z.discriminatedUnion("kind", [
  PlayerJoinedSchema,
  AvatarReadySchema,
  PlayerOnCourtSchema,
]);

export type CourtEvent = z.infer<typeof CourtEventSchema>;
export type CourtEventKind = CourtEvent["kind"];
