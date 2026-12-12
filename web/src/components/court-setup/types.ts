import type { Corners } from "@/components/demo/calibration";

/** `courts.camera_status` (CS-048). El worker nunca escribe la fuente ni trazas, solo un mensaje humano. */
export type CameraStatus = {
  connected: boolean;
  fps: number;
  latency_ms: number | null;
  last_frame_at: string | null;
  error: string | null;
};

export type SetupData = {
  courtId: string;
  camera: CameraStatus | null; // null = esta cancha no tiene cámara fija
  thumbUrl: string | null;
  corners: Corners;
  widthM: number;
  lengthM: number;
};

export type SetupState =
  | { kind: "ok"; data: SetupData }
  | { kind: "loading" }
  | { kind: "error"; message: string };

export const SETUP_ERROR = "No pudimos abrir los ajustes de la cancha. Inténtalo de nuevo en un momento.";

/** Qué hacer según el mensaje del worker (los textos de `camera_status.py`). */
export function cameraHint(error: string | null): string {
  if (!error) return "Revisa que la cámara esté encendida y en la misma red que el equipo de la cancha.";
  if (/perd[ií]/i.test(error)) return "Suele volver sola. Si sigue sin señal, revisa el cable o el Wi-Fi de la cámara.";
  return "Comprueba el cable de red o el Wi-Fi de la cámara y que el equipo de la cancha pueda alcanzarla.";
}
