/** Línea de tiempo pura del revelado (~3 s): silueta -> escaneo -> color por prendas -> pose final. */
import type { MatGroup } from "./buildCharacter";

export const REVEAL_DURATION = 3.0;

export interface RevealFrame {
  k: Record<MatGroup, number>;
  /** altura del barrido o null */
  scan: number | null;
  spot: number;
  celebrate: boolean;
  /** 0..1 opacidad del nombre y el código */
  label: number;
  done: boolean;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
const seg = (t: number, a: number, b: number) => ease((t - a) / (b - a));

export const FINAL_FRAME: RevealFrame = {
  k: { skin: 1, face: 1, hair: 1, top: 1, bottom: 1, shoes: 1, acc: 1 },
  scan: null,
  spot: 1,
  celebrate: true,
  label: 1,
  done: true,
};

export function revealFrame(t: number): RevealFrame {
  if (t >= REVEAL_DURATION) return FINAL_FRAME;
  const scanStart = 0.45;
  const scanEnd = 1.35;
  const sp = clamp((t - scanStart) / (scanEnd - scanStart));
  return {
    k: {
      shoes: seg(t, 1.2, 1.55),
      bottom: seg(t, 1.4, 1.75),
      top: seg(t, 1.6, 2.0),
      skin: seg(t, 1.85, 2.2),
      face: seg(t, 1.9, 2.25),
      hair: seg(t, 2.05, 2.4),
      acc: seg(t, 2.2, 2.55),
    },
    scan: t >= scanStart && t <= scanEnd + 0.1 ? 0.02 + 2.0 * ease(sp) : null,
    spot: seg(t, 0, 0.5),
    celebrate: t >= 2.5,
    label: seg(t, 2.55, 3.0),
    done: false,
  };
}
