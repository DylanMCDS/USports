/** Reparto del tiempo por zona (0..1 cada una, del contrato session_metrics). */
export type Zones = { paint: number; midrange: number; three: number };
export type ZonePercents = { paint: number; midrange: number; three: number };

const KEYS = ["paint", "midrange", "three"] as const;

/**
 * Porcentajes enteros que suman exactamente 100 (método del mayor resto).
 * Normaliza si las zonas no suman 1; sin datos devuelve ceros en vez de inventar un reparto.
 */
export function zonePercents(z: Zones): ZonePercents {
  const raw = KEYS.map((k) => Math.max(0, Number.isFinite(z[k]) ? z[k] : 0));
  const total = raw.reduce((a, b) => a + b, 0);
  if (total <= 0) return { paint: 0, midrange: 0, three: 0 };
  const exact = raw.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  let missing = 100 - out.reduce((a, b) => a + b, 0);
  // El punto que falta va a quien más resto tiene; en empate, en el orden pintura → media → triple.
  const order = exact.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (missing <= 0) break;
    out[i] += 1;
    missing -= 1;
  }
  return { paint: out[0], midrange: out[1], three: out[2] };
}
