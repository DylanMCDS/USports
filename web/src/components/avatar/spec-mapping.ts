/**
 * Mapeo puro AvatarSpec -> descriptor de mallas/materiales. Sin three ni WebGL,
 * para poder probarlo en node. buildCharacter.ts consume este descriptor.
 */
import type { AvatarSpec } from "@/lib/contracts";

export type Build = AvatarSpec["build"];
export type HairStyle = AvatarSpec["hair"]["style"];
export type TopType = AvatarSpec["top"]["type"];
export type BottomType = AvatarSpec["bottom"]["type"];
export type Accessory = AvatarSpec["accessories"][number];

export interface BodyParams {
  /** semiancho de hombros del torso (m) */
  shoulder: number;
  /** multiplicador de grosor de extremidades */
  limb: number;
  /** multiplicador de profundidad del torso */
  depth: number;
  /** multiplicador de ancho de cintura */
  waist: number;
}

const BODY: Record<Build, BodyParams> = {
  slim: { shoulder: 0.19, limb: 0.88, depth: 0.92, waist: 0.9 },
  athletic: { shoulder: 0.215, limb: 1, depth: 1, waist: 1 },
  broad: { shoulder: 0.245, limb: 1.14, depth: 1.1, waist: 1.12 },
};

export interface TopDescriptor {
  type: TopType;
  primary: string;
  secondary: string;
  sleeves: "none" | "short" | "long";
  hood: boolean;
  /** textura del torso (canvas): lo que se pinta */
  texture: { number: string | null; text: string | null; pocket: boolean; trim: boolean };
}

export interface BottomDescriptor {
  type: BottomType;
  color: string;
  stripe: string | null;
  length: "short" | "full";
  cuff: boolean;
}

const SLEEVES: Record<TopType, TopDescriptor["sleeves"]> = {
  jersey: "none",
  tank: "none",
  tshirt: "short",
  hoodie: "long",
  longsleeve: "long",
};

/** Color de cada accesorio derivado del look (el spec solo da el nombre). */
const GOLD = "#d9b24c";
const FRAME = "#14171c";

export interface AccessoryDescriptor {
  kind: Accessory;
  color: string;
  color2?: string;
}

export interface AvatarDescriptor {
  build: Build;
  body: BodyParams;
  skin: string;
  hair: { style: HairStyle; color: string; hidden: boolean };
  top: TopDescriptor;
  bottom: BottomDescriptor;
  shoes: { primary: string; accent: string };
  accessories: AccessoryDescriptor[];
}

export function mapSpec(spec: AvatarSpec): AvatarDescriptor {
  const { top, bottom } = spec;
  const accessories: AccessoryDescriptor[] = spec.accessories.map((kind) => {
    switch (kind) {
      case "headband":
      case "wristband":
      case "arm_sleeve":
      case "knee_sleeve":
        return { kind, color: top.secondary };
      case "cap":
        return { kind, color: top.primary, color2: top.secondary };
      case "glasses":
        return { kind, color: FRAME };
      case "chain":
        return { kind, color: GOLD };
    }
  });
  return {
    build: spec.build,
    body: BODY[spec.build],
    skin: spec.skin_tone,
    hair: { style: spec.hair.style, color: spec.hair.color, hidden: spec.hair.style === "bald" },
    top: {
      type: top.type,
      primary: top.primary,
      secondary: top.secondary,
      sleeves: SLEEVES[top.type],
      hood: top.type === "hoodie",
      texture: {
        number: top.number ?? null,
        text: top.text ?? null,
        pocket: top.type === "hoodie",
        trim: top.type === "jersey" || top.type === "tank",
      },
    },
    bottom: {
      type: bottom.type,
      color: bottom.color,
      stripe: bottom.stripe ?? null,
      length: bottom.type === "shorts" ? "short" : "full",
      cuff: bottom.type === "joggers",
    },
    shoes: { primary: spec.shoes.primary, accent: spec.shoes.accent },
    accessories,
  };
}

/** Spec aleatorio determinista (semilla) para el laboratorio. */
export function randomSpec(seed = Date.now()): AvatarSpec {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
  const hex = () =>
    "#" +
    [0, 1, 2].map(() => Math.floor(40 + rnd() * 190).toString(16).padStart(2, "0")).join("");
  const skins = ["#f1c9a5", "#e0ac69", "#c68642", "#8d5a3b", "#5c3a26"];
  const hairs = ["#0f0b0a", "#2b1d14", "#6b3e1f", "#b8791f"];
  const accs = ["headband", "wristband", "arm_sleeve", "knee_sleeve", "cap", "glasses", "chain"] as const;
  const accessories = accs.filter(() => rnd() < 0.3) as unknown as AvatarSpec["accessories"];
  const num = String(1 + Math.floor(rnd() * 98));
  return {
    skin_tone: pick(skins),
    hair: {
      style: pick(["short", "buzz", "curly", "long", "braids", "bald", "ponytail"] as const),
      color: pick(hairs),
    },
    top: {
      type: pick(["jersey", "tshirt", "tank", "hoodie", "longsleeve"] as const),
      primary: hex(),
      secondary: "#f9fafb",
      number: num,
    },
    bottom: { type: pick(["shorts", "pants", "joggers"] as const), color: hex(), stripe: "#f9fafb" },
    shoes: { primary: "#f9fafb", accent: hex() },
    accessories,
    build: pick(["slim", "athletic", "broad"] as const),
    signature: "Look aleatorio del laboratorio",
    confidence: 0.5,
  };
}
