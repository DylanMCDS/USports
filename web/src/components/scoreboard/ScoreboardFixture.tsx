"use client";

import { useEffect, useMemo, useState } from "react";
import { VirtualCourt3D } from "@/components/court3d";
import { LazyScene } from "@/components/landing/LazyScene";
import { buildScene, demoScene } from "./fixture";
import { Scoreboard, type ScoreboardStatus } from "./Scoreboard";

export interface ScoreboardFixtureProps {
  state?: "play" | "empty" | "loading" | "lost";
  /** segundo inicial */
  t?: number;
  paused?: boolean;
  joinUrl: string;
}

/** Vista de demostración del marcador con una escena sintética (demo_data). */
export function ScoreboardFixture({ state = "play", t: t0 = 0, paused = false, joinUrl }: ScoreboardFixtureProps) {
  const scene = useMemo(() => (state === "empty" ? buildScene({ durationS: 2, players: [] }) : demoScene()), [state]);
  const [t, setT] = useState(t0);

  useEffect(() => {
    if (paused || state !== "play") return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setT((t0 + (now - start) / 1000) % scene.duration_s);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, state, t0, scene]);

  const status: ScoreboardStatus = state === "loading" ? "loading" : state === "lost" ? "lost" : "live";
  return (
    <main className="flex h-dvh justify-center overflow-hidden bg-bg">
      {state === "play" && (
        <section aria-label="Cancha de muestra" className="relative hidden min-w-0 flex-1 lg:block">
          <LazyScene className="h-full">
            <VirtualCourt3D scene={scene} t={t} playing={false} cameraMode="fixed" />
          </LazyScene>
          <p className="absolute top-6 left-6 text-lead font-bold">Partido de muestra</p>
        </section>
      )}
      <Scoreboard scene={state === "loading" ? null : scene} t={t} status={status} joinUrl={joinUrl} />
    </main>
  );
}
