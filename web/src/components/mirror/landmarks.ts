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
