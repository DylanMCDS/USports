"use client";
/**
 * Laboratorio de la cancha virtual (CS-024): fixture de CS-020/CS-021 con controles de tiempo y cámara, y un contador
 * de fps. Parámetros: `?t=2` (tiempo fijo), `playing=0|1`, `cam=auto|broadcast|detail|fixed`, `n=10` (estrés), `half=1` (media cancha).
 */
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CourtSceneSchema, type CourtScene } from "@/lib/contracts/court_scene";
import { VirtualCourt3D, type CameraMode } from "@/components/court3d";
import fixture from "@/components/court3d/fixtures/court_scene_small.json";

const BASE = CourtSceneSchema.parse(fixture);
const CAMS: { id: CameraMode; label: string }[] = [
  { id: "auto", label: "Transmisión + detalle" },
  { id: "broadcast", label: "Transmisión" },
  { id: "detail", label: "Detalle" },
  { id: "fixed", label: "Fija" },
];

/** Escena de estrés: duplica jugadores (reflejados en la cancha) hasta `n`, como invitados. */
function withPlayers(scene: CourtScene, n: number): CourtScene {
  if (n <= scene.players.length) return scene;
  const extra = n - scene.players.length;
  const src = scene.players;
  const clones = Array.from({ length: extra }, (_, k) => ({ from: src[k % src.length].track_id, id: 100 + k, k }));
  const mirror = (x: number, max: number) => Math.min(max, Math.max(0, max - x));
  return {
    ...scene,
    players: [
      ...scene.players,
      ...clones.map((c) => ({ ...src.find((p) => p.track_id === c.from)!, track_id: c.id, player_code: null, display_name: null, is_registered: false })),
    ],
    frames: scene.frames.map((f) => ({
      ...f,
      players: [
        ...f.players,
        ...clones.flatMap((c) => {
          const p = f.players.find((q) => q.track_id === c.from);
          if (!p) return [];
          const y = c.k % 2 ? mirror(p.y, 15) : Math.min(15, Math.max(0, p.y + (c.k < src.length ? 2 : -2)));
          const heading = Math.atan2(Math.sin(p.heading_rad), -Math.cos(p.heading_rad));
          return [{ ...p, track_id: c.id, x: mirror(p.x, 28), y, heading_rad: heading }];
        }),
      ],
    })),
    totals: scene.totals,
  };
}

const btn = (on = false): React.CSSProperties => ({
  padding: "8px 10px",
  minHeight: 44,
  borderRadius: 10,
  border: "1px solid var(--line-strong)",
  background: on ? "var(--text)" : "var(--surface)",
  color: on ? "var(--bg)" : "var(--text)",
  cursor: "pointer",
  fontFamily: "var(--font-body)",
  fontWeight: 500,
});

export default function CourtLab() {
  return (
    <Suspense fallback={<main style={{ minHeight: "100vh", background: "var(--bg)" }} />}>
      <Lab />
    </Suspense>
  );
}

function Lab() {
  const q = useSearchParams();
  const qt = q.get("t");
  const qcam = q.get("cam") as CameraMode | null;
  // `t` fija el tiempo solo en pausa (`playing=0`); reproduciendo, el reloj del componente arranca en 0
  const [playing, setPlaying] = useState(() => q.get("playing") !== "0");
  const [time, setTime] = useState<number | undefined>(() =>
    q.get("playing") === "0" && qt !== null && !Number.isNaN(Number(qt)) ? Number(qt) : undefined,
  );
  const [cam, setCam] = useState<CameraMode>(() => (qcam && CAMS.some((c) => c.id === qcam) ? qcam : "auto"));
  const [n, setN] = useState(() => Math.max(BASE.players.length, Math.min(10, Number(q.get("n")) || BASE.players.length)));
  const [now, setNow] = useState(0);
  const [half, setHalf] = useState(() => q.get("half") === "1");
  const scene = useMemo(() => ({ ...withPlayers(BASE, n), half_court: half }), [n, half]);

  // contador de fps (rAF de la página: el lienzo dibuja en el mismo ciclo)
  const fpsRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (ts: number) => {
      frames++;
      if (ts - last >= 500) {
        if (fpsRef.current) fpsRef.current.textContent = String(Math.round((frames * 1000) / (ts - last)));
        frames = 0;
        last = ts;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const shown = time ?? now;
  return (
    <main style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "var(--bg)", color: "var(--text)" }}>
      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <VirtualCourt3D scene={scene} t={time} playing={playing} cameraMode={cam} onTime={setNow} />
        <div
          style={{
            position: "absolute",
            top: 16,
            left: 16,
            fontFamily: "var(--font-display)",
            fontVariantNumeric: "tabular-nums",
            textShadow: "0 2px 10px rgba(0,0,0,.85)",
          }}
        >
          <span className="motion-reduce:hidden">
            <span ref={fpsRef} data-testid="fps" style={{ fontSize: 38, fontWeight: 800 }}>
            0
          </span>
            <span style={{ fontFamily: "var(--font-body)", fontSize: 16, marginLeft: 4 }}>fps</span>
          </span>
          <div style={{ fontFamily: "var(--font-body)", fontSize: 12, color: "var(--text-2)" }}>
            {scene.mode === "replay" ? "Repetición" : "En vivo"} · Datos de muestra
          </div>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          padding: "12px 16px 16px",
          paddingInlineStart: 48,
          background: "var(--surface)",
          borderTop: "1px solid var(--line)",
        }}
      >
        <button
          style={btn()}
          onClick={() => {
            if (time !== undefined) setTime(undefined);
            setPlaying((p) => (time !== undefined ? true : !p));
          }}
        >
          {playing && time === undefined ? "Pausa" : "Reproducir"}
        </button>
        <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: "min(100%, 214px)" }}>
          <span style={{ color: "var(--text-2)" }}>Tiempo</span>
          <input
            type="range"
            min={0}
            max={scene.duration_s}
            step={0.1}
            value={shown}
            onChange={(e) => {
              setPlaying(false);
              setTime(Number(e.target.value));
            }}
            style={{ flex: 1, minWidth: 0 }}
            aria-label="Tiempo de la escena"
          />
          <span style={{ fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums", fontSize: 21, minWidth: 56 }}>
            {shown.toFixed(1)} s
          </span>
        </label>
        {CAMS.map((c) => (
          <button key={c.id} style={btn(cam === c.id)} aria-pressed={cam === c.id} onClick={() => setCam(c.id)}>
            {c.label}
          </button>
        ))}
        <button style={btn(n === 10)} aria-pressed={n === 10} onClick={() => setN((v) => (v === 10 ? BASE.players.length : 10))}>
          10 jugadores
        </button>
        <button style={btn(half)} aria-pressed={half} onClick={() => setHalf((v) => !v)}>
          Media cancha
        </button>
      </div>
    </main>
  );
}
