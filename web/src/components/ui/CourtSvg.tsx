import clsx from "clsx";
import { useId, type ReactNode } from "react";

/**
 * FIBA court, 1 unit = 10 cm.
 * Half court: 150 x 140 (baseline at y = 0, half-way line at y = 140).
 * Full court: 150 x 280. Children are drawn in this coordinate system on top of the lines,
 * so heatmap blobs and shot dots can use real court positions.
 */
export const COURT = {
  width: 150,
  halfLength: 140,
  basketY: 15.75, // 1.575 m from the baseline
  basketX: 75,
  threeRadius: 67.5, // 6.75 m
  cornerInset: 9, // 0.90 m from the sideline
  paintHalfWidth: 24.5, // 4.90 m lane
  freeThrowY: 58, // 5.80 m
  ftRadius: 18,
  restrictedRadius: 12.5,
} as const;

export type ZoneId = "paint" | "mid" | "three";
/** Intensity 0..1 per zone; colored with the heat ramp. */
export type ZoneHeat = Partial<Record<ZoneId, number>>;

/**
 * Sequential heat ramp (DESIGN.md): --heat-0 (bg) -> --heat-1 -> --heat-2 (accent) -> --heat-3 (glow).
 * Returns a CSS color built from the tokens, so SVG/DOM consumers stay in sync with globals.css.
 * Use it in `style={{ fill: heatColor(t) }}`.
 */
export function heatColor(t: number): string {
  const x = Math.min(1, Math.max(0, t)) * 3;
  const i = Math.min(2, Math.floor(x));
  const pct = Math.round((x - i) * 100);
  return `color-mix(in srgb, var(--heat-${i + 1}) ${pct}%, var(--heat-${i}))`;
}

/** For canvas / three.js consumers: read the ramp from the computed tokens once, then interpolate. */
export function readHeatStops(el: Element = document.documentElement): [number, number, number][] {
  const cs = getComputedStyle(el);
  const probe = document.createElement("canvas").getContext("2d")!;
  return [0, 1, 2, 3].map((k) => {
    probe.fillStyle = "#000";
    probe.fillStyle = cs.getPropertyValue(`--heat-${k}`).trim();
    const hex = probe.fillStyle as string; // normalized to #rrggbb
    return [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16)) as [number, number, number];
  });
}

export function heatColorFromStops(stops: [number, number, number][], t: number): string {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const m = stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f));
  return `rgb(${m[0]} ${m[1]} ${m[2]})`;
}

/** Court meters (28 x 15, x along the length from a baseline, y across) to SVG units. */
export const courtToSvg = (xm: number, ym: number): [number, number] => [ym * 10, xm * 10];

export type CourtPoint = { x: number; y: number; r?: number; t?: number };

/** Dots at court positions in meters. `t` (0..1) colors them with the heat ramp. */
export function CourtPoints({ points }: { points: CourtPoint[] }) {
  return (
    <g>
      {points.map((p, i) => {
        const [cx, cy] = courtToSvg(p.x, p.y);
        return <circle key={i} cx={cx} cy={cy} r={(p.r ?? 0.3) * 10} style={{ fill: p.t === undefined ? "var(--text)" : heatColor(p.t) }} />;
      })}
    </g>
  );
}

/** A track (e.g. a player's path) through court positions in meters. */
export function CourtPath({ points, width = 0.18 }: { points: [number, number][]; width?: number }) {
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${courtToSvg(x, y).join(" ")}`).join("");
  return <path d={d} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={width * 10} style={{ stroke: "var(--text)" }} />;
}

export type HeatGrid = {
  /** Row-major values 0..1. Row 0 touches the baseline; column 0 is the left sideline. */
  cells: number[];
  cols?: number; // default 14
  rows?: number; // default 8
  /** Soft blend between cells (default true). */
  smooth?: boolean;
};

const { width: W, basketX: BX, basketY: BY, threeRadius: R3, cornerInset: CI } = COURT;
const ARC_DY = Math.sqrt(R3 * R3 - (BX - CI) ** 2); // where the corner line meets the arc
const CORNER_END = BY + ARC_DY;
const PL = BX - COURT.paintHalfWidth, PR = BX + COURT.paintHalfWidth;
const R = COURT.restrictedRadius;

const PAINT = `M${PL} 0H${PR}V${COURT.freeThrowY}H${PL}Z`;
const ARC_AREA = `M${CI} 0V${CORNER_END.toFixed(2)}A${R3} ${R3} 0 0 0 ${W - CI} ${CORNER_END.toFixed(2)}V0Z`;
const MID = `${ARC_AREA}${PAINT}`; // evenodd: arc area minus lane
const THREE = `M0 0H${W}V${COURT.halfLength}H0Z${ARC_AREA}`; // evenodd: half court minus arc area

function HalfLines({ cls }: { cls?: string }) {
  const { freeThrowY: FT, ftRadius: FR } = COURT;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" className={cls}>
      {/* lane */}
      <path data-testid="court-paint" d={PAINT} />
      {/* free-throw circle: solid outer half, dashed inner half */}
      <path d={`M${BX - FR} ${FT}A${FR} ${FR} 0 0 0 ${BX + FR} ${FT}`} />
      <path d={`M${BX - FR} ${FT}A${FR} ${FR} 0 0 1 ${BX + FR} ${FT}`} strokeDasharray="2.2 2.6" />
      {/* three-point line */}
      <path
        data-testid="court-three-point"
        d={`M${CI} 0V${CORNER_END.toFixed(2)}A${R3} ${R3} 0 0 0 ${W - CI} ${CORNER_END.toFixed(2)}V0`}
      />
      {/* restricted area (no-charge arc) */}
      <path d={`M${BX - R} 0V${BY}A${R} ${R} 0 0 0 ${BX + R} ${BY}V0`} />
      {/* backboard and rim */}
      <path d={`M${BX - 9} 12H${BX + 9}`} strokeWidth="1.6" />
      <circle cx={BX} cy={BY} r="2.25" />
      <path d={`M${BX} 12V${BY - 2.25}`} />
    </g>
  );
}

function HeatCells({ cells, cols = 14, rows = 8, smooth = true }: HeatGrid) {
  const uid = useId().replace(/:/g, "");
  const cw = COURT.width / cols;
  const ch = COURT.halfLength / rows;
  // Each cell becomes a translucent blob; the blur merges neighbours into soft glow.
  // Low values stay transparent (alpha ramp) instead of painting dark squares.
  const blobs = cells
    .slice(0, cols * rows)
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v > 0.04)
    .sort((a, b) => a.v - b.v);
  return (
    <g clipPath={`url(#${uid}-clip)`} data-testid="court-heat">
      <defs>
        <clipPath id={`${uid}-clip`}><rect x="0" y="0" width={COURT.width} height={COURT.halfLength} /></clipPath>
        <filter id={`${uid}-soft`} filterUnits="userSpaceOnUse" x="-40" y="-40" width={COURT.width + 80} height={COURT.halfLength + 80}>
          <feGaussianBlur stdDeviation={Math.max(cw, ch) * 0.7} />
        </filter>
      </defs>
      <g filter={smooth ? `url(#${uid}-soft)` : undefined}>
        {blobs.map(({ v, i }) => (
          <ellipse
            key={i}
            cx={((i % cols) + 0.5) * cw}
            cy={(Math.floor(i / cols) + 0.5) * ch}
            rx={cw * 0.95}
            ry={ch * 0.95}
            style={{ fill: heatColor(0.3 + 0.7 * v), opacity: +(Math.min(1, v * 1.25) ** 1.2).toFixed(3) }}
          />
        ))}
      </g>
    </g>
  );
}

export type CourtSvgProps = {
  variant?: "half" | "full";
  /** Per-zone heat (half court only). */
  zones?: ZoneHeat;
  /** Heat cells over the half court (row 0 = baseline). */
  heat?: HeatGrid;
  /** Glowing lines (use sparingly: hero moments). */
  glow?: boolean;
  /** Overlay drawn in court units, e.g. heat blobs or shot dots. */
  children?: ReactNode;
  className?: string;
  /** Accessible name; omit for decorative courts. */
  title?: string;
};

export function CourtSvg({ variant = "half", zones, heat, glow, children, className, title }: CourtSvgProps) {
  const uid = useId().replace(/:/g, "");
  const full = variant === "full";
  const H = full ? COURT.halfLength * 2 : COURT.halfLength;
  const lines = "stroke-[var(--court-line,var(--line))]";
  const strokeW = 0.9;
  const zoneFills = (flip?: boolean) =>
    zones && (
      <g transform={flip ? `translate(${W} ${H}) rotate(180)` : undefined} data-testid="court-zones">
        {zones.three !== undefined && <path d={THREE} fillRule="evenodd" style={{ fill: heatColor(zones.three) }} />}
        {zones.mid !== undefined && <path d={MID} fillRule="evenodd" style={{ fill: heatColor(zones.mid) }} />}
        {zones.paint !== undefined && <path d={PAINT} style={{ fill: heatColor(zones.paint) }} />}
      </g>
    );

  return (
    <svg
      viewBox={`-2 -2 ${W + 4} ${H + 4}`}
      className={clsx("block h-auto w-full", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      style={{ ["--court-line" as string]: glow ? "var(--glow)" : "var(--line)" }}
    >
      {glow && (
        <defs>
          <filter id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
        </defs>
      )}
      <rect x="0" y="0" width={W} height={H} rx="1" fill="var(--bg)" />
      {zoneFills()}
      {heat && <HeatCells {...heat} />}
      {full && zones && zoneFills(true)}
      {glow && (
        <g filter={`url(#${uid}-glow)`} opacity=".85" strokeWidth={strokeW * 2.4}>
          <HalfLines cls={lines} />
          {full && (
            <g transform={`translate(${W} ${H}) rotate(180)`}>
              <HalfLines cls={lines} />
            </g>
          )}
        </g>
      )}
      <g strokeWidth={strokeW}>
        <rect x="0" y="0" width={W} height={H} rx="1" fill="none" className={lines} />
        <HalfLines cls={lines} />
        {full && (
          <g transform={`translate(${W} ${H}) rotate(180)`}>
            <HalfLines cls={lines} />
          </g>
        )}
        {/* half-way line + center circle */}
        <path d={`M0 ${COURT.halfLength}H${W}`} fill="none" className={lines} />
        <path
          d={full
            ? `M${BX - 18} ${COURT.halfLength}a18 18 0 1 0 36 0a18 18 0 1 0 -36 0`
            : `M${BX - 18} ${COURT.halfLength}A18 18 0 0 1 ${BX + 18} ${COURT.halfLength}`}
          fill="none"
          className={lines}
        />
      </g>
      {children}
    </svg>
  );
}
