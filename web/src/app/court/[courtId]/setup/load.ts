import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { CourtCalibrationSchema } from "@/lib/contracts";
import { COURT_SIZE_M, DEFAULT_CORNERS, type Corners } from "@/components/demo/calibration";
import { SETUP_ERROR, type CameraStatus, type SetupState } from "@/components/court-setup/types";

const HOUR = 3600;

function parseCamera(raw: unknown): CameraStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    connected: r.connected === true,
    fps: typeof r.fps === "number" ? r.fps : 0,
    latency_ms: typeof r.latency_ms === "number" ? r.latency_ms : null,
    last_frame_at: typeof r.last_frame_at === "string" ? r.last_frame_at : null,
    error: typeof r.error === "string" ? r.error : null,
  };
}

/** Lee la cancha con la service role (solo se llama tras comprobar al organizador). */
export async function loadSetup(courtId: string, admin?: SupabaseClient): Promise<SetupState> {
  try {
    const sb = admin ?? createAdminClient();
    const { data: court, error } = await sb.from("courts").select("calibration, camera_status").eq("id", courtId).maybeSingle();
    if (error) {
      console.error("[setup] courts query", error.message);
      return { kind: "error", message: SETUP_ERROR };
    }
    if (!court) return { kind: "error", message: "No encontramos esta cancha. Revisa el enlace." };
    const cal = CourtCalibrationSchema.safeParse(court.calibration);
    const signed = await sb.storage.from("worker").createSignedUrl(`courts/${courtId}/thumb.jpg`, HOUR);
    return {
      kind: "ok",
      data: {
        courtId,
        camera: parseCamera(court.camera_status),
        thumbUrl: signed.error ? null : (signed.data?.signedUrl ?? null),
        corners: cal.success ? (cal.data.corners as Corners) : DEFAULT_CORNERS,
        widthM: cal.success ? cal.data.width_m : COURT_SIZE_M.width_m,
        lengthM: cal.success ? cal.data.length_m : COURT_SIZE_M.length_m,
      },
    };
  } catch (e) {
    console.error("[setup] unexpected", e instanceof Error ? e.message : e);
    return { kind: "error", message: SETUP_ERROR };
  }
}
