import { CourtSvg } from "@/components/ui/CourtSvg";
import { StatTile } from "@/components/ui/StatTile";
import type { SessionMetrics } from "@/lib/contracts";

/** Wow 3: las piezas reales del resumen (StatTile y mapa de calor sobre CourtSvg) con datos de ejemplo. */
export function WowSummary({ m }: { m: SessionMetrics }) {
  return (
    <div className="flex h-full flex-col gap-3 bg-surface p-4">
      <div className="grid grid-cols-2 gap-3">
        <StatTile data-testid="stat-tile" label="Distancia" value={m.distance_m / 1000} decimals={1} unit="km" note="estimado por visión" />
        <StatTile data-testid="stat-tile" label="Vel. máxima" value={m.top_speed_kmh} decimals={1} unit="km/h" />
        <StatTile data-testid="stat-tile" label="Sprints" value={m.sprints} />
        <StatTile data-testid="stat-tile" label="Saltos" value={m.jumps} note={`mejor ${Math.round(m.max_jump_cm)} cm`} />
      </div>
      <CourtSvg heat={{ cells: m.heatmap.values, cols: 14, rows: 8 }} title="Mapa de calor de ejemplo en media cancha" />
    </div>
  );
}
