import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Device, KioskStore, PhotoBytes, Turn, TurnStatus } from "./types";

const TURN_COLS = "id, court_id, player_id, status, created_at, expires_at";
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/** Almacén real: service role en servidor. Las tablas de la tablet no tienen acceso para anon ni authenticated. */
export function createSupabaseKioskStore(sb: SupabaseClient = createAdminClient()): KioskStore {
  const turns = () => sb.from("photo_turns");
  return {
    async courtExists(courtId) {
      return ok(await sb.from("courts").select("id").eq("id", courtId).maybeSingle()) !== null;
    },
    async playerIdByCode(code) {
      const row = ok(await sb.from("players").select("id").eq("player_code", code).maybeSingle());
      return (row as { id: string } | null)?.id ?? null;
    },
    async playerExists(playerId) {
      return ok(await sb.from("players").select("id").eq("id", playerId).maybeSingle()) !== null;
    },

    async putPairingCode(c) {
      ok(await sb.from("kiosk_pairing_codes").delete().eq("court_id", c.court_id).is("used_at", null));
      ok(await sb.from("kiosk_pairing_codes").insert(c));
    },
    async consumePairingCode(codeHash, nowIso) {
      const row = ok(
        await sb
          .from("kiosk_pairing_codes")
          .update({ used_at: nowIso })
          .eq("code_hash", codeHash)
          .is("used_at", null)
          .gt("expires_at", nowIso)
          .select("court_id")
          .maybeSingle(),
      );
      return (row as { court_id: string } | null) ?? null;
    },

    async upsertDevice(d) {
      ok(await sb.from("kiosk_devices").upsert(d, { onConflict: "court_id" }));
    },
    async deviceByTokenHash(h) {
      return (ok(await sb.from("kiosk_devices").select("*").eq("token_hash", h).maybeSingle()) as Device | null) ?? null;
    },
    async deviceForCourt(courtId) {
      return (ok(await sb.from("kiosk_devices").select("*").eq("court_id", courtId).maybeSingle()) as Device | null) ?? null;
    },
    async touchDevice(courtId, atIso) {
      ok(await sb.from("kiosk_devices").update({ last_seen_at: atIso }).eq("court_id", courtId));
    },

    async activeTurns(courtId) {
      const rows = ok(
        await turns().select(TURN_COLS).eq("court_id", courtId).in("status", ["waiting", "in_turn"]).order("created_at", { ascending: true }),
      );
      return (rows ?? []) as Turn[];
    },
    async activeTurnForPlayer(playerId) {
      const row = ok(await turns().select(TURN_COLS).eq("player_id", playerId).in("status", ["waiting", "in_turn"]).maybeSingle());
      return (row as Turn | null) ?? null;
    },
    async latestTurn(playerId, courtId) {
      const rows = ok(
        await turns().select(TURN_COLS).eq("player_id", playerId).eq("court_id", courtId).order("created_at", { ascending: false }).limit(1),
      );
      return ((rows ?? [])[0] as Turn | undefined) ?? null;
    },
    async insertTurn(t) {
      return ok(await turns().insert(t).select(TURN_COLS).single()) as Turn;
    },
    async transitionTurn(id: string, from: TurnStatus, patch) {
      const row = ok(
        await turns()
          .update({ ...patch, ...(patch.status === "in_turn" ? { activated_at: new Date().toISOString() } : {}) })
          .eq("id", id)
          .eq("status", from)
          .select(TURN_COLS)
          .maybeSingle(),
      );
      return (row as Turn | null) ?? null;
    },

    async saveSelfie(playerId: string, photo: PhotoBytes) {
      const path = `${playerId}/selfie.${EXT[photo.contentType]}`;
      const up = await sb.storage.from("selfies").upload(path, photo.bytes, { upsert: true, contentType: photo.contentType });
      if (up.error) throw new Error(up.error.message);
      ok(await sb.from("players").update({ selfie_path: path }).eq("id", playerId));
      return path;
    },
  };
}
