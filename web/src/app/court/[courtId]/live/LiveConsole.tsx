"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useReducedMotionPref } from "@/components/ui/useReducedMotion";
import type { Tracks } from "@/lib/contracts";
import { CourtMinimap } from "@/components/tracking/CourtMinimap";
import { TrackedVideo } from "@/components/tracking/TrackedVideo";
import type { OverlaySample } from "@/components/tracking/TrackingOverlay";
import { AppShell } from "@/components/ui/AppShell";
import { Badge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatTile } from "@/components/ui/StatTile";

export type LiveState =
  | {
      kind: "ok";
      fixture: boolean;
      sources: { src: string; type: string }[];
      tracks: Tracks;
      calibration: { x: number; y: number }[];
      avatarUrl: string | null;
      playerName: string | null;
    }
  | { kind: "empty"; reason: "no-session" | "not-found" | "not-ready" }
  | { kind: "error"; message: string };

const EMPTY_COPY = {
  "no-session": ["Elige una sesión", "Abre esta pantalla desde tu resumen o con el enlace de tu sesión."],
  "not-found": ["No encontramos esa sesión", "Revisa el enlace o entra con tu código de jugador."],
  "not-ready": ["Aún estamos procesando tu video", "Vuelve en un momento: en cuanto termine, aquí verás tu halo en la cancha."],
} as const;

function Message({ title, body, tone }: { title: string; body: string; tone?: "bad" }) {
  return (
    <AppShell alwaysNav>
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center gap-4 px-4 py-16" role={tone ? "alert" : "status"}>
        {tone && <Badge tone="bad" solid>Algo salió mal</Badge>}
        <h1 className="num text-h1 font-extrabold uppercase">{title}</h1>
        <p className="text-body text-text-2">{body}</p>
        <Link href="/" className="text-body font-bold text-text underline underline-offset-4">Volver al inicio</Link>
      </div>
    </AppShell>
  );
}

export function LiveConsole({ state }: { state: LiveState }) {
  const [sample, setSample] = useState<OverlaySample | null>(null);
  const reduced = useReducedMotionPref();
  const onSample = useCallback((s: OverlaySample) => setSample(s), []);

  if (state.kind === "empty") return <Message title={EMPTY_COPY[state.reason][0]} body={EMPTY_COPY[state.reason][1]} />;
  if (state.kind === "error") return <Message tone="bad" title="No pudimos abrir la sesión" body={state.message} />;

  const s = sample;
  const aside = (
    <div className="flex flex-col gap-6" data-testid="live-panel">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-caption font-medium text-text-2">Siguiendo a</span>
          <span className="num truncate text-title font-extrabold">{state.playerName ?? "Tu jugador"}</span>
        </div>
        <Badge tone={s?.targetVisible ? "ok" : "neutral"}>{s ? (s.targetVisible ? "En cancha" : "Fuera de cuadro") : "Cargando"}</Badge>
      </div>

      {s ? (
        <StatTile live className="!rounded-none border-y border-line !px-0 !py-5 [&_.num]:text-glow" size="lg" label="Velocidad ahora" value={s.targetVisible ? s.speedKmh : 0} unit="km/h" decimals={1} note="estimado por visión" data-testid="live-speed" />
      ) : (
        <Skeleton shape="tile" className="h-40" />
      )}

      <div className="grid grid-cols-2 gap-3 [&>div]:!p-0">
        {s ? (
          <>
            <StatTile live label="Velocidad máx." value={s.topSpeedKmh} unit="km/h" decimals={1} />
            <StatTile live label="Distancia" value={s.distM} unit="m" decimals={0} />
          </>
        ) : (
          <>
            <Skeleton shape="tile" />
            <Skeleton shape="tile" />
          </>
        )}
      </div>

      <section aria-label="Minimapa" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lead font-bold">Tu rastro</h2>
          <span className="text-caption text-text-2">últimos 2 s</span>
        </div>
        <CourtMinimap court={s?.court ?? null} trail={s?.trail ?? []} others={s?.others} className="bg-bg p-3" />
      </section>
    </div>
  );

  return (
    <AppShell alwaysNav aside={aside} data-testid="live-console">
      <div className="flex flex-1 flex-col gap-5 pt-4 lg:p-8">
        <div className="relative lg:overflow-hidden lg:rounded-control">
          <TrackedVideo
            sources={state.sources}
            tracks={state.tracks}
            avatarPng={state.avatarUrl}
            calibration={state.calibration}
            onSample={onSample}
            debug={state.fixture}
            autoPlay={state.fixture && !reduced}
            loop={state.fixture}
            label="Video de la cancha con el jugador resaltado"
          />
        </div>
        <div className="order-first flex items-center justify-between gap-3 px-4 lg:px-0">
          <h1 className="num text-title font-extrabold uppercase md:text-h2">Cancha en vivo</h1>
          {state.fixture && <Badge>Vista de prueba</Badge>}
        </div>
      </div>
    </AppShell>
  );
}
