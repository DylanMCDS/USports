/** Landmarks de MediaPipe Pose (33, normalizados) → COCO-17 [x, y, conf] como los usa `pose_lift.py`. */
export interface Landmark {
  x: number;
  y: number;
  visibility?: number;
}
export type Keypoint = [number, number, number];
export type Coco17 = (Keypoint | null)[];

/** Índice BlazePose de cada punto COCO-17 (nariz, ojos, orejas, hombros, codos, muñecas, caderas, rodillas, tobillos). */
export const BLAZE_TO_COCO = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28] as const;

export function toCoco17(lm: Landmark[]): Coco17 {
  return BLAZE_TO_COCO.map((i) => {
    const p = lm[i];
    return p ? ([p.x, p.y, p.visibility ?? 1] as Keypoint) : null;
  });
}

/** Centro de la persona en la imagen (caderas; si no, hombros; si no, el promedio de lo visible). */
export function bodyCenter(kp: Coco17, minConf = 0.3): { x: number; y: number } | null {
  const ok = (i: number) => (kp[i] && kp[i]![2] >= minConf ? kp[i]! : null);
  for (const [a, b] of [[11, 12], [5, 6]] as const) {
    const pa = ok(a);
    const pb = ok(b);
    if (pa && pb) return { x: (pa[0] + pb[0]) / 2, y: (pa[1] + pb[1]) / 2 };
  }
  const vis = kp.filter((p): p is Keypoint => !!p && p[2] >= minConf);
  if (vis.length < 4) return null;
  return { x: vis.reduce((s, p) => s + p[0], 0) / vis.length, y: vis.reduce((s, p) => s + p[1], 0) / vis.length };
}

/** Caderas, rodillas y tobillos (COCO 11–16). */
const LOWER = [11, 12, 13, 14, 15, 16] as const;

/**
 * Sin rodillas y al menos un tobillo bien vistos (alguien sentado o muy cerca), MediaPipe inventa caderas y piernas:
 * se descartan para que el avatar quede de pie y derecho en lugar de agacharse.
 */
export function trustedBody(kp: Coco17, minConf = 0.5): Coco17 {
  const v = (i: number) => kp[i]?.[2] ?? 0;
  const legsSeen = v(13) >= minConf && v(14) >= minConf && Math.max(v(15), v(16)) >= minConf;
  if (legsSeen) return kp;
  const out = [...kp];
  for (const i of LOWER) out[i] = null;
  return out;
}

/** Caja de los puntos visibles: [xMin, yMin, xMax, yMax]. */
function box(kp: Coco17, minConf = 0.3): [number, number, number, number] | null {
  const vis = kp.filter((p): p is Keypoint => !!p && p[2] >= minConf);
  if (vis.length < 4) return null;
  const xs = vis.map((p) => p[0]);
  const ys = vis.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * MediaPipe a veces devuelve a la misma persona dos veces, casi encimada. Si el centro de una detección cae dentro
 * de la caja de otra, es la misma persona: se queda la que tiene más puntos visibles. Devuelve los índices a conservar.
 */
export function dedupe(kps: Coco17[], minConf = 0.3): number[] {
  const info = kps.map((kp) => {
    const b = box(kp, minConf);
    const seen = kp.filter((p) => p && p[2] >= minConf).length;
    return { b, seen, c: b && { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 } };
  });
  const order = info.map((_, i) => i).sort((a, b) => info[b].seen - info[a].seen || a - b);
  const kept: number[] = [];
  for (const i of order) {
    const me = info[i];
    if (!me.b || !me.c) continue;
    const inside = (c: { x: number; y: number }, b: [number, number, number, number]) =>
      c.x >= b[0] && c.x <= b[2] && c.y >= b[1] && c.y <= b[3];
    if (kept.some((j) => inside(me.c!, info[j].b!) || inside(info[j].c!, me.b!))) continue;
    kept.push(i);
  }
  return kept.sort((a, b) => a - b);
}
