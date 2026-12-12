import type { ReactNode } from "react";

function Row({ id, label, note, value, unit }: { id: string; label: string; note: ReactNode; value: ReactNode; unit?: string }) {
  return (
    <div data-testid={`metric-${id}`} className="flex items-center justify-between gap-4 py-3">
      <dt>
        <span className="block text-body">{label}</span>
        <span className="block text-caption text-text-2">{note}</span>
      </dt>
      <dd className="num shrink-0 text-title font-extrabold">
        <span>{value}</span>
        {unit && <span className="ml-1 font-body text-body font-medium text-text-2">{unit}</span>}
      </dd>
    </div>
  );
}

/** Métricas de apoyo. Los tiros son estimados: la cámara ve el lanzamiento, no si entró. */
export function SecondaryMetrics({ avgSpeedKmh, shots }: { avgSpeedKmh: number | null; shots: number | null }) {
  return (
    <section data-testid="summary-secondary">
    <h2 className="num mb-4 text-title font-extrabold uppercase">Más números</h2>
    <dl className="divide-y divide-line border-y border-line">
      {avgSpeedKmh == null ? (
        <Row id="avg-speed" label="Velocidad media" note="no medido" value="—" />
      ) : (
        <Row id="avg-speed" label="Velocidad media" note="estimado por visión" value={avgSpeedKmh.toFixed(1)} unit="km/h" />
      )}
      {shots == null ? (
        <Row id="shots" label="Tiros" note="no medido" value="—" />
      ) : (
        <Row id="shots" label="Tiros estimados" note="sabemos que tiraste, no si entró" value={shots} />
      )}
    </dl>
    </section>
  );
}
