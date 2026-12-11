import { useId } from "react";
import { COURT, CourtSvg, heatColor } from "@/components/ui/CourtSvg";

/** heatmap del contrato session_metrics: fila 0 junto a la línea de fondo, columna 0 en la banda izquierda. */
export type Heatmap = { cols: number; rows: number; values: number[] };

/** Celdas por debajo de esto no se dibujan: no pintamos cuadros oscuros donde no jugaste. */
const MIN_HEAT = 0.04;

/**
 * La media cancha con el mapa de calor como manchas de luz cálida: un gradiente radial por celda,
 * colores de la rampa de tokens (--heat-0..3), las más intensas encima.
 */
export function HeatGlow({ heatmap, title = "Mapa de calor de tu sesión en media cancha", className }: { heatmap: Heatmap; title?: string; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const { cols, rows } = heatmap;
  const cw = COURT.width / cols;
  const ch = COURT.halfLength / rows;
  const r = Math.max(cw, ch) * 1.25;
  const blobs = heatmap.values
    .slice(0, cols * rows)
    .map((v, i) => ({ v: Math.min(1, Math.max(0, v)), i }))
    .filter(({ v }) => v > MIN_HEAT)
    .sort((a, b) => a.v - b.v);

  return (
    <CourtSvg title={title} className={className}>
      <defs>
        {blobs.map(({ v, i }) => (
          <radialGradient key={i} id={`${uid}-g${i}`}>
            <stop offset="0%" style={{ stopColor: heatColor(0.35 + 0.65 * v), stopOpacity: +(0.35 + 0.6 * v).toFixed(3) }} />
            <stop offset="55%" style={{ stopColor: heatColor(0.25 + 0.6 * v), stopOpacity: +(0.2 * v).toFixed(3) }} />
            <stop offset="100%" style={{ stopColor: heatColor(0), stopOpacity: 0 }} />
          </radialGradient>
        ))}
      </defs>
      <g style={{ mixBlendMode: "screen" }}>
        {blobs.map(({ v, i }) => (
          <circle
            key={i}
            data-testid="heat-blob"
            data-v={v.toFixed(2)}
            cx={+(((i % cols) + 0.5) * cw).toFixed(2)}
            cy={+((Math.floor(i / cols) + 0.5) * ch).toFixed(2)}
            r={+(r * (0.8 + 0.4 * v)).toFixed(2)}
            fill={`url(#${uid}-g${i})`}
          />
        ))}
      </g>
    </CourtSvg>
  );
}
