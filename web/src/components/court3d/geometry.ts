/**
 * Líneas de cancha FIBA en metros, en los ejes del contrato `court_scene`: x a lo largo (0..28), y a lo ancho (0..15),
 * origen en la esquina de la línea de fondo local. Puro (sin three): polilíneas 2D que `CourtMesh` convierte en cintas.
 */
export const COURT = {
  length: 28,
  width: 15,
  /** centro del aro desde la línea de fondo */
  basketX: 1.575,
  rimHeight: 3.05,
  rimR: 0.225,
  /** tablero: cara a 1.2 m de la línea de fondo, 1.8 × 1.05, borde inferior a 2.9 m */
  boardX: 1.2,
  boardW: 1.8,
  boardH: 1.05,
  boardBottom: 2.9,
  threeR: 6.75,
  /** las rectas del triple corren a 0.9 m de las bandas */
  threeSide: 0.9,
  keyW: 4.9,
  keyLen: 5.8,
  circleR: 1.8,
  noChargeR: 1.25,
  lineW: 0.05,
} as const;

export type Pt = [number, number];
export type Polyline = { pts: Pt[]; closed?: boolean };

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 48): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
};

/** Líneas de un extremo (aro en x=0); `mirror` lo refleja al aro de x=28. */
function endLines(mirror: boolean): Polyline[] {
  const C = COURT;
  const mx = (p: Pt): Pt => (mirror ? [C.length - p[0], p[1]] : p);
  const mid = C.width / 2;
  const bx = C.basketX;
  const s = C.threeSide;
  const dy = mid - s;
  const dx = Math.sqrt(C.threeR ** 2 - dy ** 2);
  const a = Math.asin(dy / C.threeR);
  const three: Pt[] = [[0, s], [bx + dx, s], ...arc(bx, mid, C.threeR, -a, a, 64).slice(1, -1), [bx + dx, C.width - s], [0, C.width - s]];
  const k = C.keyW / 2;
  const key: Pt[] = [[0, mid - k], [C.keyLen, mid - k], [C.keyLen, mid + k], [0, mid + k]];
  const ft = arc(C.keyLen, mid, C.circleR, -Math.PI, Math.PI, 48);
  const noCharge = arc(bx, mid, C.noChargeR, -Math.PI / 2, Math.PI / 2, 24);
  return [three, key, ft, noCharge].map((pts) => ({ pts: pts.map(mx) }));
}

/** Todas las líneas de la cancha completa o de media cancha (el aro local en x=0). */
export function courtLines(halfCourt: boolean): Polyline[] {
  const C = COURT;
  const mid = C.width / 2;
  const half = C.length / 2;
  const L = halfCourt ? half : C.length;
  const out: Polyline[] = [
    { pts: [[0, 0], [L, 0], [L, C.width], [0, C.width]], closed: true },
    ...endLines(false),
  ];
  if (halfCourt) {
    out.push({ pts: arc(half, mid, C.circleR, Math.PI / 2, (3 * Math.PI) / 2, 32) });
  } else {
    out.push({ pts: [[half, 0], [half, C.width]] });
    out.push({ pts: arc(half, mid, C.circleR, -Math.PI, Math.PI, 64) });
    out.push(...endLines(true));
  }
  return out;
}

/** Extensión en x de lo que se dibuja y se encuadra. */
export const courtSpan = (halfCourt: boolean) => (halfCourt ? COURT.length / 2 : COURT.length);
