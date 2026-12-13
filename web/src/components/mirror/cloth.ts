/**
 * Color de la ropa desde los pixeles del video: mediana por canal en el torso (playera) y de la cadera a las rodillas
 * (short), lejos de los bordes para no tomar piel ni fondo. Se calcula en el equipo; ningún pixel sale de él.
 */
import { MIN_CONF } from "./lift";
import type { Coco17, Keypoint } from "./landmarks";

export interface Img {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export type Rgb = [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Muestras RGB del cuadrilátero entre dos pares de puntos (arriba a1→a2, abajo b1→b2), en u∈[.25,.75], v∈[v0,v1]. */
function sampleQuad(img: Img, a1: Keypoint, a2: Keypoint, b1: Keypoint, b2: Keypoint, v0: number, v1: number, n = 9): Rgb[] {
  const out: Rgb[] = [];
  for (let iu = 0; iu < n; iu++)
    for (let iv = 0; iv < n; iv++) {
      const u = lerp(0.25, 0.75, iu / (n - 1));
      const v = lerp(v0, v1, iv / (n - 1));
      const x = Math.floor(lerp(lerp(a1[0], a2[0], u), lerp(b1[0], b2[0], u), v) * img.width);
      const y = Math.floor(lerp(lerp(a1[1], a2[1], u), lerp(b1[1], b2[1], u), v) * img.height);
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const k = (y * img.width + x) * 4;
      out.push([img.data[k], img.data[k + 1], img.data[k + 2]]);
    }
  return out;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

export function medianRgb(px: Rgb[]): Rgb | null {
  if (px.length < 8) return null;
  return [median(px.map((p) => p[0])), median(px.map((p) => p[1])), median(px.map((p) => p[2]))];
}

export const toHex = (c: Rgb) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

/** Muestras crudas de playera y short de un cuadro (para votar varios cuadros antes de decidir). */
export function clothSamples(img: Img, kp: Coco17): { top: Rgb[]; bottom: Rgb[] } {
  const ok = (i: number) => (kp[i] && kp[i]![2] >= MIN_CONF ? kp[i]! : null);
  const [ls, rs, lh, rh, lk, rk] = [5, 6, 11, 12, 13, 14].map(ok);
  return {
    top: ls && rs && lh && rh ? sampleQuad(img, rs, ls, rh, lh, 0.25, 0.8) : [],
    bottom: lh && rh && lk && rk ? sampleQuad(img, rh, lh, rk, lk, 0.15, 0.6) : [],
  };
}

export function clothColors(img: Img, kp: Coco17): { top: string | null; bottom: string | null } {
  const s = clothSamples(img, kp);
  const top = medianRgb(s.top);
  const bottom = medianRgb(s.bottom);
  return { top: top && toHex(top), bottom: bottom && toHex(bottom) };
}
