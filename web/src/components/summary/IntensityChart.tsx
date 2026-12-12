"use client";

import { useState } from "react";
import type { Highlight } from "@/lib/contracts";
import { reelOffset, useReelSeek } from "./ReelPlayer";

const KIND: Record<Highlight["kind"], string> = { sprint: "Sprint", jump: "Salto", shot: "Tiro", hustle: "Esfuerzo" };

function mmss(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/** Speed vs time. Line + soft area in SVG (stretched, non-scaling strokes); markers and labels are HTML so text stays crisp. */
export function IntensityChart({ series, highlights }: { series: { t: number; speed_kmh: number }[]; highlights: Highlight[] }) {
  const W = 600, H = 200;
  const reel = useReelSeek();
  const [readout, setReadout] = useState<string | null>(null);
  const select = (h: Highlight, i: number) => {
    const peak = Math.max(0, ...series.filter((p) => p.t >= h.start_s && p.t <= h.end_s).map((p) => p.speed_kmh));
    setReadout(`${KIND[h.kind]} · ${mmss(h.start_s)} · ${peak.toFixed(1)} km/h`);
    const at = reelOffset(highlights, i);
    if (at !== null) reel?.seek(at);
  };
  const tMax = Math.max(1, series.at(-1)?.t ?? 1);
  const vMax = Math.max(10, Math.ceil(Math.max(...series.map((p) => p.speed_kmh), 0) / 5) * 5);
  // Mean per bucket keeps the line readable (1260 points -> ~90).
  const bucket = Math.max(1, Math.ceil(series.length / 90));
  const pts: [number, number][] = [];
  for (let i = 0; i < series.length; i += bucket) {
    const slice = series.slice(i, i + bucket);
    const peak = Math.max(...slice.map((p) => p.speed_kmh));
    const avg = slice.reduce((a, p) => a + p.speed_kmh, 0) / slice.length;
    pts.push([(slice[0].t / tMax) * W, H - ((avg * 0.5 + peak * 0.5) / vMax) * H]);
  }
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const area = `${line}L${pts.at(-1)?.[0] ?? W} ${H}L0 ${H}Z`;
  const yAt = (t: number) => {
    const i = Math.min(pts.length - 1, Math.max(0, Math.round((t / tMax) * (pts.length - 1))));
    return pts[i]?.[1] ?? H;
  };
  const ticks = [0, vMax / 2, vMax];
  const marked = highlights.filter((h) => h.start_s <= tMax);
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * tMax);

  return (
    <div data-testid="summary-intensity">
      <div className="relative pl-9">
        <div className="relative h-[200px] md:h-[240px]">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label="Velocidad a lo largo de la sesión">
            <defs>
              <linearGradient id="ic-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--accent)" stopOpacity=".35" />
                <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {ticks.map((v) => (
              <line key={v} x1="0" x2={W} y1={H - (v / vMax) * H} y2={H - (v / vMax) * H} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={area} fill="url(#ic-fill)" />
            <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {ticks.map((v) => (
            <span key={v} className="num absolute -left-9 w-7 -translate-y-1/2 text-right text-caption text-text-2" style={{ top: `${100 - (v / vMax) * 100}%` }}>
              {Math.round(v)}
            </span>
          ))}
          {marked.map((h, i) => (
            <button
              type="button"
              key={i}
              data-testid="intensity-mark"
              onClick={() => select(h, i)}
              className="num absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-caption font-extrabold"
              style={{ left: `${(h.start_s / tMax) * 100}%`, top: `${(yAt(h.start_s) / H) * 100}%`, background: "var(--bg)", borderColor: "var(--glow)", color: "var(--glow)" }}
              aria-label={`${i + 1}. ${KIND[h.kind]} en ${mmss(h.start_s)}: ${h.caption}`}
              title={`${KIND[h.kind]} · ${mmss(h.start_s)}`}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="num relative mt-2 h-4 text-caption text-text-2">
          {xTicks.map((t, i) => (
            <span key={i} className="absolute" style={{ left: `${(t / tMax) * 100}%`, transform: i === 0 ? "none" : i === xTicks.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}>
              {mmss(t)}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-1 pl-9 text-caption text-text-2">km/h por minuto de sesión</p>
      <p data-testid="intensity-readout" aria-live="polite" className="num mt-3 min-h-6 text-body font-bold text-glow">
        {readout ?? "Toca una jugada para verla en tu reel."}
      </p>
      {marked.length > 0 && (
        <ol className="mt-4 flex flex-col divide-y divide-line" aria-label="Momentos destacados">
          {marked.map((h, i) => (
            <li key={i} className="flex items-baseline gap-3 py-3">
              <span className="num w-5 text-lead font-extrabold text-glow">{i + 1}</span>
              <span className="flex-1 text-body">
                <span className="font-bold">{KIND[h.kind]}</span>
                <span className="text-text-2"> · {h.caption}</span>
              </span>
              <span className="num text-body text-text-2">{mmss(h.start_s)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
