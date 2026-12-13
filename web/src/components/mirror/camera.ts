/** Elige la cámara del Espejo por nombre (?camara=droidcam): útil cuando el equipo tiene varias. */
export interface CameraDevice {
  deviceId: string;
  kind: string;
  label: string;
}

export function pickCamera(devices: CameraDevice[], wanted: string | null): string | null {
  const q = wanted?.trim().toLowerCase();
  if (!q) return null;
  return devices.find((d) => d.kind === "videoinput" && d.label.toLowerCase().includes(q))?.deviceId ?? null;
}

/** El texto de `?camara=` en la dirección, si lo hay. */
export const wantedCamera = (): string | null =>
  typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("camara") : null;
