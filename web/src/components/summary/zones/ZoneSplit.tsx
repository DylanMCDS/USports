import clsx from "clsx";
import { zonePercents, type Zones } from "./percent";

const LABELS = [
  ["paint", "Pintura"],
  ["midrange", "Media distancia"],
  ["three", "Triples"],
] as const;

/** % del tiempo en cada zona; los tres enteros suman 100. */
export function ZoneSplit({ zones, className }: { zones: Zones; className?: string }) {
  const pct = zonePercents(zones);
  return (
    <div className={clsx("flex flex-col gap-2", className)}>
      <dl className="grid grid-cols-3 divide-x divide-line">
        {LABELS.map(([key, label]) => (
          <div key={key} data-testid={`zone-${key}`} className="flex flex-col gap-1 px-3 first:pl-0 last:pr-0">
            <dt className="text-body text-text-2">{label}</dt>
            <dd className="num text-h2 font-extrabold">
              <span data-testid="zone-pct">{pct[key]}</span>
              <span className="font-body text-lead font-medium text-text-2">%</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-caption text-text-2">% del tiempo en cancha · estimado por visión</p>
    </div>
  );
}
