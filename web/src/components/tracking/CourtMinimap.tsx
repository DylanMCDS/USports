import { CourtSvg, courtToSvg } from "@/components/ui/CourtSvg";

export type CourtMinimapProps = {
  /** Target position and the last ~2 s of positions (oldest first), worker court meters: x across 0..15, y from the baseline. */
  court: [number, number] | null;
  trail: [number, number][];
  /** Other visible players, same coordinates. */
  others?: [number, number][];
  className?: string;
};

/** Worker court meters (x across, y from baseline) -> SVG units of the half-court CourtSvg (transposed). */
const toSvg = ([x, y]: [number, number]) => courtToSvg(y, x);
const clampPt = ([x, y]: [number, number]): [number, number] => [Math.min(15, Math.max(0, x)), Math.min(14, Math.max(0, y))];

/** Half court with the target's fading 2 s trail. */
export function CourtMinimap({ court, trail, others = [], className }: CourtMinimapProps) {
  const pts = trail.map((p) => toSvg(clampPt(p)));
  const head = court ? toSvg(clampPt(court)) : null;
  return (
    <div data-testid="court-minimap" className={className}>
      <CourtSvg title="Minimapa de la cancha con tu rastro de los últimos 2 segundos" glow>
        {others.map((p, i) => {
          const [cx, cy] = toSvg(clampPt(p));
          return <circle key={i} cx={cx} cy={cy} r={2.4} fill="none" strokeWidth={1.2} style={{ stroke: "var(--text-2)" }} />;
        })}
        {pts.slice(1).map((p, i) => {
          const a = pts[i];
          const k = (i + 1) / pts.length; // 0 old .. 1 new
          return (
            <line
              key={i}
              x1={a[0]} y1={a[1]} x2={p[0]} y2={p[1]}
              strokeLinecap="round"
              strokeWidth={1 + 3 * k}
              opacity={0.08 + 0.92 * k * k}
              style={{ stroke: "var(--accent)" }}
            />
          );
        })}
        {head && (
          <g data-testid="minimap-target">
            <circle cx={head[0]} cy={head[1]} r={7} opacity={0.25} style={{ fill: "var(--glow)" }} />
            <circle cx={head[0]} cy={head[1]} r={3.6} strokeWidth={1.4} style={{ fill: "var(--accent)", stroke: "var(--glow)" }} />
          </g>
        )}
      </CourtSvg>
    </div>
  );
}
