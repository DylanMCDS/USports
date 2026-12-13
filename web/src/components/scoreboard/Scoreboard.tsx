"use client";

import clsx from "clsx";
import { animate } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import type { CourtScene } from "@/lib/contracts/court_scene";
import { EASE, useReducedMotionPref } from "@/components/ui/useReducedMotion";
import { eventsAt, fastestNow, fmt1, rankAt, type Metric, type ScoreEvent } from "./leaderboard";

export type ScoreboardStatus = "live" | "loading" | "lost";

export interface ScoreboardProps {
  /** null mientras llega la escena. */
  scene: CourtScene | null;
  /** segundo de la escena que se muestra */
  t: number;
  status?: ScoreboardStatus;
  /** URL de check-in para el QR del estado vacío */
  joinUrl: string;
  /** mini avatar PNG por track_id (players.avatar_png_path ya resuelto) */
  avatarUrls?: Record<number, string>;
  metric?: Metric;
  /** filas del ranking, de 3 a 5 */
  maxRows?: number;
  className?: string;
}

/** El cintillo muestra el último evento durante 4 s. */
export const TICKER_S = 4;
const KIND_WEIGHT: Record<ScoreEvent["kind"], number> = { record: 3, sprint: 2, steal: 1, jump: 1 };

export function latestEvent(events: ScoreEvent[], t: number): ScoreEvent | null {
  let best: ScoreEvent | null = null;
  for (const e of events) {
    if (t - e.t >= TICKER_S) continue;
    if (!best || e.t > best.t || (e.t === best.t && KIND_WEIGHT[e.kind] > KIND_WEIGHT[best.kind])) best = e;
  }
  return best;
}

/** km/h que cuentan hasta el valor nuevo; con movimiento reducido, salto directo. */
function CountingNumber({ value, className, testId }: { value: number; className?: string; testId?: string }) {
  const reduced = useReducedMotionPref();
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  // El texto inicial no cambia: después lo escribe solo el efecto, para que React no pise la animación.
  const [initial] = useState(() => fmt1(value));
  useEffect(() => {
    const write = (v: number) => {
      shown.current = v;
      if (ref.current) ref.current.textContent = fmt1(v);
    };
    if (reduced) return write(value);
    const c = animate(shown.current, value, { duration: 0.4, ease: EASE, onUpdate: write, onComplete: () => write(value) });
    return () => c.stop();
  }, [value, reduced]);
  return (
    <span data-testid={testId} ref={ref} className={className}>
      {initial}
    </span>
  );
}

function BallIcon() {
  return (
    <svg role="img" aria-label="Tiene el balón" viewBox="0 0 24 24" className="h-7 w-7 shrink-0">
      <circle cx="12" cy="12" r="10" fill="var(--accent)" />
      <g fill="none" stroke="var(--accent-ink)" strokeWidth="1.4">
        <path d="M2 12h20M12 2v20" />
        <path d="M5 5c3 3 3 11 0 14M19 5c-3 3-3 11 0 14" />
      </g>
    </svg>
  );
}

function Avatar({ src, label }: { src?: string; label: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- PNG ya generado en el check-in
    return <img src={src} alt="" className="h-[72px] w-[72px] rounded-full bg-bg object-cover ring-2 ring-glow" />;
  }
  return (
    <span aria-hidden className="num flex h-[72px] w-[72px] items-center justify-center rounded-full bg-bg text-title text-glow ring-2 ring-glow">
      {label.replace(/^US-/, "").slice(0, 2)}
    </span>
  );
}

function QrSvg({ url }: { url: string }) {
  const path = useMemo(() => {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
    let d = "";
    for (let r = 0; r < modules.size; r++)
      for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) d += `M${c + 1} ${r + 1}h1v1h-1z`;
    return { d, size: modules.size + 2 };
  }, [url]);
  return (
    <svg
      role="img"
      aria-label="Código QR para entrar a la cancha"
      viewBox={`0 0 ${path.size} ${path.size}`}
      shapeRendering="crispEdges"
      className="h-[280px] w-[280px] rounded-tile bg-text p-2"
    >
      <path d={path.d} fill="var(--bg)" />
    </svg>
  );
}

const distance = (m: number) => (m >= 1000 ? `${fmt1(m / 1000)} km` : `${Math.round(m)} m`);

export function Scoreboard({ scene, t, status = "live", joinUrl, avatarUrls = {}, metric = "top_speed", maxRows = 4, className }: ScoreboardProps) {
  const leader = scene ? fastestNow(scene, t) : null;
  const rows = scene ? rankAt(scene, t, metric).slice(0, Math.min(5, Math.max(3, maxRows))) : [];
  const event = scene ? latestEvent(eventsAt(scene, t), t) : null;
  const mode = scene?.mode === "live" ? "En vivo · ~3 s" : "Repetición";
  const loading = status === "loading" || !scene;

  return (
    <section
      data-testid="scoreboard"
      aria-label="Marcador"
      className={clsx("broadcast-panel relative flex h-full max-h-[1080px] w-full max-w-[400px] shrink-0 flex-col overflow-hidden bg-surface text-text", className)}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-6 py-4 text-lead">
        <span className="flex items-center gap-2 font-bold">
          {scene?.mode === "live" && status !== "lost" && <span aria-hidden className="h-3 w-3 rounded-full bg-bad" />}
          {scene ? mode : "Marcador"}
        </span>
        <span className="text-text-2">Estimado por visión</span>
      </header>

      {status === "lost" && (
        <p role="alert" className="shrink-0 border-b border-line bg-bad px-6 py-3 text-lead font-bold text-bad-ink">
          Conexión perdida · reintentando
        </p>
      )}

      {loading ? (
        <div className="flex flex-1 flex-col gap-6 px-6 py-8" aria-busy="true">
          <p className="text-lead text-text-2">Cargando la cancha…</p>
          <div className="skeleton h-[220px] rounded-tile" />
          <div className="skeleton h-[96px] rounded-tile" />
          <div className="skeleton h-[96px] rounded-tile" />
        </div>
      ) : !leader ? (
        <div data-testid="scoreboard-empty" className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
          <QrSvg url={joinUrl} />
          <h2 className="num text-h2 font-extrabold uppercase">Escanea y entra a la cancha</h2>
          <p className="text-lead text-text-2">Tu avatar aparece aquí en segundos.</p>
        </div>
      ) : (
        <div className={clsx("flex min-h-0 flex-1 flex-col", status === "lost" && "grayscale")}>
          <div data-testid="scoreboard-hero" className="speed-leader flex shrink-0 flex-col gap-4 border-b border-line px-6 pb-6 pt-5">
            <p className="text-lead font-bold text-text-2">Líder de velocidad</p>
            <div className="flex items-center gap-4">
              <Avatar src={avatarUrls[leader.trackId]} label={leader.label} />
              <span className="num text-h2 font-extrabold">{leader.label}</span>
            </div>
            <p className="flex items-baseline gap-3">
              <CountingNumber key={leader.trackId} testId="hero-speed" value={leader.speedKmh} className="num text-mega font-extrabold text-glow" />
              <span className="font-body text-[48px] leading-none font-bold text-text-2">
                km/h
              </span>
            </p>
          </div>

          <ol aria-label="Ranking por velocidad máxima" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {rows.map((r) => (
              <li key={r.trackId} data-testid="scoreboard-row" className="flex flex-1 flex-col justify-center gap-1 border-b border-line px-6 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="num truncate text-title font-bold">{r.label}</span>
                    {r.hasBall && <BallIcon />}
                  </span>
                  <span className="num shrink-0 text-h1 font-extrabold">
                    {r.currentKmh === null ? "–" : fmt1(r.currentKmh)}
                    <span className="ml-1 font-body text-[25px] font-bold text-text-2">km/h</span>
                  </span>
                </div>
                <p className="text-lead text-text-2">
                  máx {fmt1(r.topSpeedKmh)} km/h · {distance(r.distanceM)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {event && status !== "loading" && (
        <p
          data-testid="scoreboard-ticker"
          role="status"
          aria-live="polite"
          className="score-ticker rise shrink-0 border-t border-line bg-bg px-6 py-4 text-title font-bold text-glow"
        >
          {event.text}
        </p>
      )}
    </section>
  );
}
