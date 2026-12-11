/**
 * Tiny planar homography (no dependencies).
 * Court convention (worker): x ACROSS the width (0..15 m), y from the baseline (0..14 m, half court).
 * `calibration.corners` = 4 normalized image points: baseline_left, baseline_right, halfline_right, halfline_left.
 */

export type Pt = [number, number];
/** 3x3 row-major matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Solve A x = b (n x n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error("Homografía degenerada: las esquinas son colineales.");
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Homography H with dst ~ H * src from exactly four point pairs. */
export function computeHomography(src: Pt[], dst: Pt[]): Mat3 {
  if (src.length !== 4 || dst.length !== 4) throw new Error("Se necesitan exactamente 4 puntos.");
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1] as Mat3;
}

export function applyHomography(H: Mat3, [x, y]: Pt): Pt {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export const HALF_COURT_M = { width: 15, length: 14 } as const;

/** Builds the image -> court (meters) homography from the 4 normalized calibration corners. */
export function courtHomography(
  corners: ReadonlyArray<{ x: number; y: number }>,
  widthM: number = HALF_COURT_M.width,
  lengthM: number = HALF_COURT_M.length,
): Mat3 {
  const src = corners.map((c) => [c.x, c.y] as Pt);
  return computeHomography(src, [[0, 0], [widthM, 0], [widthM, lengthM], [0, lengthM]]);
}

/** Normalized image point -> [x across, y from baseline] in meters. */
export function projectToCourt(
  corners: ReadonlyArray<{ x: number; y: number }>,
  nx: number,
  ny: number,
): Pt | null {
  try {
    return applyHomography(courtHomography(corners), [nx, ny]);
  } catch {
    return null;
  }
}
