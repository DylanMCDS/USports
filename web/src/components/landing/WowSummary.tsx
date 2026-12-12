import { CourtSvg } from "@/components/ui/CourtSvg";
import { StatTile } from "@/components/ui/StatTile";
import { statValue } from "@/components/summary/SummaryView";
import type { SessionMetrics } from "@/lib/contracts";

/** Wow 3: las piezas reales del resumen (StatTile y mapa de calor sobre CourtSvg) con datos de ejemplo. */
export function WowSummary({ m }: { m: SessionMetrics }) {
  return (
    <div className="grid h-full grid-cols-[1fr_1fr] items-center gap-4 bg-surface p-4">
      <div className="flex flex-col gap-2">
        <StatTile data-testid="stat-tile" className="p-0" label="Distancia" value={m.distance_m / 1000} decimals={1} unit="km" />
        <StatTile data-testid="stat-tile" className="p-0" label="Vel. máxima" decimals={1} {...statValue(m.top_speed_kmh, "km/h")} />
      </div>
      <CourtSvg heat={{ cells: m.heatmap.values, cols: 14, rows: 8 }} title="Mapa de calor de ejemplo en media cancha" />
    </div>
  );
}
