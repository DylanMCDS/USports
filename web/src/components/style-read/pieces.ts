import type { AvatarSpec } from "@/lib/contracts";

export type StylePiece = { key: string; label: string; value: string; swatches: string[] };

const TOP: Record<AvatarSpec["top"]["type"], string> = {
  jersey: "Jersey",
  tshirt: "Playera",
  tank: "Tank",
  hoodie: "Sudadera",
  longsleeve: "Manga larga",
};
const BOTTOM: Record<AvatarSpec["bottom"]["type"], string> = { shorts: "Short", pants: "Pants", joggers: "Joggers" };
const HAIR: Record<AvatarSpec["hair"]["style"], string> = {
  short: "Corto",
  buzz: "Rapado",
  curly: "Rizado",
  long: "Largo",
  braids: "Trenzas",
  bald: "Sin pelo",
  ponytail: "Coleta",
};
const ACCESSORY: Record<AvatarSpec["accessories"][number], string> = {
  headband: "Banda",
  wristband: "Muñequera",
  arm_sleeve: "Manga de brazo",
  knee_sleeve: "Rodillera",
  cap: "Gorra",
  glasses: "Lentes",
  chain: "Cadena",
};

/** Lo que leímos de la foto, en palabras para el jugador (nunca las claves del contrato). */
export function detectedPieces(spec: AvatarSpec): StylePiece[] {
  const top = [TOP[spec.top.type], spec.top.number ? `#${spec.top.number}` : null, spec.top.text ?? null].filter(Boolean).join(" · ");
  const bottom = spec.bottom.stripe ? `${BOTTOM[spec.bottom.type]} con franja` : BOTTOM[spec.bottom.type];
  const pieces: StylePiece[] = [
    { key: "top", label: "Playera", value: top, swatches: [spec.top.primary, spec.top.secondary] },
    { key: "bottom", label: "Short", value: bottom, swatches: spec.bottom.stripe ? [spec.bottom.color, spec.bottom.stripe] : [spec.bottom.color] },
    { key: "shoes", label: "Tenis", value: "Con tus colores", swatches: [spec.shoes.primary, spec.shoes.accent] },
    { key: "hair", label: "Pelo", value: HAIR[spec.hair.style], swatches: spec.hair.style === "bald" ? [] : [spec.hair.color] },
  ];
  if (spec.accessories.length) {
    pieces.push({ key: "accessories", label: "Accesorios", value: spec.accessories.map((a) => ACCESSORY[a]).join(", "), swatches: [] });
  }
  return pieces;
}
