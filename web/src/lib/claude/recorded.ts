import { AvatarSpecSchema, type AvatarSpec } from "@/lib/contracts";

/** Puerta de IA con respuestas grabadas (CS-033). La grabación es un respaldo, no el producto:
 *  solo responde con DEMO_MODE=1 y solo si la foto es exactamente la del paquete de ejemplo. */

/** SHA-256 de worker/example/photo.jpg (un test lo compara contra el archivo). */
export const EXAMPLE_PHOTO_SHA256 = "6a87f6ba99cde983f9551bbe597a78685980d8180540dafe8e0462177d0e0c65";

/** Copia de worker/example/avatar_spec.json (un test comprueba que sean idénticos). */
export const RECORDED_AVATAR_SPEC: AvatarSpec = {
  "skin_tone": "#8d5a3b", // design-lint: ok · dato grabado del avatar, no estilo de UI
  "hair": {
    "style": "short",
    "color": "#1a1412" // design-lint: ok · dato grabado del avatar, no estilo de UI
  },
  "top": {
    "type": "jersey",
    "primary": "#1f3a8a", // design-lint: ok · dato grabado del avatar, no estilo de UI
    "secondary": "#f5c518", // design-lint: ok · dato grabado del avatar, no estilo de UI
    "number": "23",
    "text": "SOL"
  },
  "bottom": {
    "type": "shorts",
    "color": "#111827", // design-lint: ok · dato grabado del avatar, no estilo de UI
    "stripe": "#f5c518" // design-lint: ok · dato grabado del avatar, no estilo de UI
  },
  "shoes": {
    "primary": "#f9fafb", // design-lint: ok · dato grabado del avatar, no estilo de UI
    "accent": "#ef4444" // design-lint: ok · dato grabado del avatar, no estilo de UI
  },
  "accessories": [
    "wristband",
    "knee_sleeve"
  ],
  "build": "athletic",
  "signature": "Camiseta azul y oro con el 23, tenis blancos",
  "confidence": 0.86
};

export class ModelOutputError extends Error {
  constructor(message = "La salida del modelo no cumple el esquema.") {
    super(message);
    this.name = "ModelOutputError";
  }
}

export function demoModeOn(): boolean {
  const v = process.env.DEMO_MODE?.trim().toLowerCase();
  return v === "1" || v === "true";
}

/** Valida una salida de Claude contra el contrato AvatarSpec; lanza ModelOutputError si no cumple. */
export function parseAvatarSpec(raw: unknown): AvatarSpec {
  const parsed = AvatarSpecSchema.safeParse(raw);
  if (!parsed.success) throw new ModelOutputError();
  return parsed.data;
}

/** El avatar grabado para ese hash de foto, o null. No mira DEMO_MODE: la puerta es del llamador. */
export function recordedAvatarFor(photoSha256: string): AvatarSpec | null {
  return photoSha256 === EXAMPLE_PHOTO_SHA256 ? parseAvatarSpec(RECORDED_AVATAR_SPEC) : null;
}
