import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CourtCalibrationSchema, TracksSchema, type CourtCalibration, type Tracks } from "@/lib/contracts";

export type LiveData = {
  tracks: Tracks;
  calibration: CourtCalibration["corners"];
  videoUrl: string;
  avatarUrl: string | null;
  playerName: string | null;
};

export type LiveResult =
  | { kind: "ok"; data: LiveData }
  | { kind: "empty"; reason: "no-session" | "not-found" | "not-ready" }
  | { kind: "error"; message: string };

const HOUR = 3600;
// Fallback when the court has no calibration yet (same placeholder the worker uses).
const DEFAULT_CORNERS: CourtCalibration["corners"] = [
  { x: 0.06, y: 0.86 }, { x: 0.94, y: 0.86 }, { x: 0.78, y: 0.34 }, { x: 0.22, y: 0.34 },
];

/**
 * Server-side data flow for /court/[courtId]/live?session=ID.
 * 1. The caller (anon-auth cookie) is resolved with the user client.
 * 2. The session row is read with the admin client, then access is checked here: owner, or status `ready` (shareable).
 * 3. tracks.json comes from the PRIVATE `worker` bucket (admin download) and is validated with zod.
 * 4. The video gets a 1 h signed URL from the private `videos` bucket; the avatar PNG is a public URL.
 */
export async function loadLive(sessionId: string | undefined): Promise<LiveResult> {
  if (!sessionId) return { kind: "empty", reason: "no-session" };
  try {
    const admin = createAdminClient();
    const { data: session, error } = await admin
      .from("sessions")
      .select("id, player_id, court_id, status, video_path, tracks_path")
      .eq("id", sessionId)
      .maybeSingle();
    if (error) return { kind: "error", message: error.message };
    if (!session) return { kind: "empty", reason: "not-found" };

    let userId: string | null = null;
    try {
      const { data } = await (await createClient()).auth.getUser();
      userId = data.user?.id ?? null;
    } catch {
      userId = null;
    }
    // Same answer for "does not exist" and "not yours" so ids cannot be probed.
    if (session.player_id !== userId && session.status !== "ready") return { kind: "empty", reason: "not-found" };
    if (!session.tracks_path || !session.video_path) return { kind: "empty", reason: "not-ready" };

    const [tracksFile, signed, court, player] = await Promise.all([
      admin.storage.from("worker").download(session.tracks_path),
      admin.storage.from("videos").createSignedUrl(session.video_path, HOUR),
      admin.from("courts").select("calibration").eq("id", session.court_id).maybeSingle(),
      admin.from("players").select("display_name, avatar_png_path").eq("id", session.player_id).maybeSingle(),
    ]);
    if (tracksFile.error || !tracksFile.data) return { kind: "error", message: "No pudimos leer el seguimiento de esta sesión." };
    if (signed.error || !signed.data) return { kind: "error", message: "No pudimos preparar el video." };

    const tracks = TracksSchema.parse(JSON.parse(await tracksFile.data.text()));
    const cal = CourtCalibrationSchema.safeParse(court.data?.calibration);
    const avatarPath = player.data?.avatar_png_path as string | null | undefined;
    return {
      kind: "ok",
      data: {
        tracks,
        calibration: cal.success ? cal.data.corners : DEFAULT_CORNERS,
        videoUrl: signed.data.signedUrl,
        avatarUrl: avatarPath ? admin.storage.from("avatars").getPublicUrl(avatarPath).data.publicUrl : null,
        playerName: (player.data?.display_name as string | null | undefined) ?? null,
      },
    };
  } catch (e) {
    return { kind: "error", message: e instanceof Error ? e.message : "Error inesperado." };
  }
}
