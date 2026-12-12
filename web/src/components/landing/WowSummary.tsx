import { CourtSvg } from "@/components/ui/CourtSvg";
import { StatTile } from "@/components/ui/StatTile";
import type { SessionMetrics } from "@/lib/contracts";

/** Wow 3: las piezas reales del resumen (StatTile y mapa de calor sobre CourtSvg) con datos de ejemplo. */
export function WowSummary({ m }: { m: SessionMetrics }) {
  return (
    <div className="flex h-full flex-col justify-between gap-3 bg-surface p-4">
      <div className="grid grid-cols-2 gap-3">
        <StatTile data-testid="stat-tile" label="Distancia" value={m.distance_m / 1000} decimals={1} unit="km" note="estimado por visión" />
        <StatTile data-testid="stat-tile" label="Vel. máxima" value={m.top_speed_kmh} decimals={1} unit="km/h" />
      </div>
      <CourtSvg className="shrink-0" heat={{ cells: m.heatmap.values, cols: 14, rows: 8 }} title="Mapa de calor de ejemplo en media cancha" />
    </div>
  );
}
