"use client";

import { useEffect, useMemo, useState } from "react";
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
    <main className="flex h-dvh justify-end overflow-hidden bg-bg">
      <Scoreboard scene={state === "loading" ? null : scene} t={t} status={status} joinUrl={joinUrl} />
    </main>
  );
}
