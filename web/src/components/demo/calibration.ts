/** Calibración de la cancha en la pantalla de demo. Orden de esquinas: el del contrato `calibration`
 * (línea de fondo izquierda, línea de fondo derecha, medio campo derecha, medio campo izquierda). */
export type Corner = { x: number; y: number };
export type Corners = [Corner, Corner, Corner, Corner];

export const CORNER_NAMES = ["Fondo izquierda", "Fondo derecha", "Medio campo derecha", "Medio campo izquierda"] as const;

/** Estimación inicial: la de `public/demo/fixture-calibration.json` (trapecio típico de una cámara alta). */
export const DEFAULT_CORNERS: Corners = [
  { x: 0.06, y: 0.86 },
  { x: 0.94, y: 0.86 },
  { x: 0.78, y: 0.34 },
  { x: 0.22, y: 0.34 },
];

export const COURT_SIZE_M = { width_m: 15, length_m: 14 } as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Mueve una esquina a (x, y) normalizados, siempre dentro del cuadro. */
export function moveCorner(corners: Corners, index: number, x: number, y: number): Corners {
  const next = corners.map((c, i) => (i === index ? { x: clamp01(x), y: clamp01(y) } : c));
  return next as Corners;
}

/** Puntero (px de pantalla) → coordenada normalizada dentro de `rect`. */
export function pointerToNormalized(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): Corner {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return { x: clamp01((clientX - rect.left) / rect.width), y: clamp01((clientY - rect.top) / rect.height) };
}
