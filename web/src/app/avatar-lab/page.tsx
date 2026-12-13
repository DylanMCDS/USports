"use client";
import { useEffect, useRef, useState } from "react";
import type { AvatarSpec } from "@/lib/contracts";
import { Avatar3D, AvatarReveal, BodyChoice, toPng, type Body, type Pose } from "@/components/avatar";
import { BODIES } from "@/lib/contracts";
import { randomSpec } from "@/components/avatar/spec-mapping";
import curly from "@/components/avatar/fixtures/curly_tank.json";
import ponytail from "@/components/avatar/fixtures/ponytail_longsleeve.json";
import bald from "@/components/avatar/fixtures/bald_tshirt.json";
import braids from "@/components/avatar/fixtures/braids_hoodie.json";
import base from "@/components/avatar/fixtures/default.json";

const FIXTURES: { name: string; spec: AvatarSpec }[] = [
  { name: "default", spec: base as AvatarSpec },
  { name: "curly_tank", spec: curly as AvatarSpec },
  { name: "ponytail_longsleeve", spec: ponytail as AvatarSpec },
  { name: "bald_tshirt", spec: bald as AvatarSpec },
  { name: "braids_hoodie", spec: braids as AvatarSpec },
];
const POSES: Pose[] = ["idle", "dribble", "celebrate"];

const btn = (on = false): React.CSSProperties => ({
  padding: "8px 12px",
  minHeight: 44,
  borderRadius: 10,
  border: "1px solid var(--line-strong)",
  background: on ? "var(--text)" : "var(--surface)",
  color: on ? "var(--bg)" : "var(--text)",
  cursor: "pointer",
});

export default function AvatarLab() {
  const [idx, setIdx] = useState(0);
  const [random, setRandom] = useState<AvatarSpec | null>(null);
  const [pose, setPose] = useState<Pose>("idle");
  const [reveal, setReveal] = useState(0);
  const [ready, setReady] = useState(false);
  const [bare, setBare] = useState(false);
  const [png, setPng] = useState<{ url: string; bytes: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState<Body>("blocky");
  const spec: AvatarSpec = { ...(random ?? FIXTURES[idx].spec), body };
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- lectura única de la URL en una página de desarrollo */
    const q = new URLSearchParams(window.location.search);
    const s = Number(q.get("spec"));
    if (Number.isInteger(s) && s >= 0 && s < FIXTURES.length) setIdx(s);
    const p = q.get("pose") as Pose | null;
    if (p && POSES.includes(p)) setPose(p);
    const b = q.get("body") as Body | null;
    if (b && (BODIES as readonly string[]).includes(b)) setBody(b);
    if (q.get("reveal")) setReveal(1);
    if (q.get("bare")) setBare(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const exportPng = async () => {
    setBusy(true);
    try {
      const blob = await toPng(spec, { size: 768, pose });
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      setPng({ url: urlRef.current, bytes: blob.size });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--text)", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      {!bare && <h1 style={{ fontSize: 21, margin: 0 }}>Avatar de muestra</h1>}
      <div style={{ display: bare ? "none" : "flex", flexWrap: "wrap", gap: 8 }}>
        {FIXTURES.map((f, i) => (
          <button key={["Local", "Visitante", "Manga larga", "Camiseta", "Sudadera"][i]} style={btn(!random && i === idx)} onClick={() => (setRandom(null), setIdx(i))}>
            {["Local", "Visitante", "Manga larga", "Camiseta", "Sudadera"][i]}
          </button>
        ))}
        <button style={btn(!!random)} onClick={() => setRandom(randomSpec())}>
          Aleatorio
        </button>
      </div>
      <div style={{ display: bare ? "none" : "flex", flexWrap: "wrap", gap: 8 }}>
        <BodyChoice value={body} onChange={setBody} />
      </div>
      <div style={{ display: bare ? "none" : "flex", flexWrap: "wrap", gap: 8 }}>
        {POSES.map((p) => (
          <button key={p} aria-pressed={p === pose} style={btn(p === pose)} onClick={() => setPose(p)}>
            {({ idle: "En posición", dribble: "Bote", celebrate: "Festejo" })[p]}
          </button>
        ))}
        <button style={btn()} onClick={() => setReveal((r) => r + 1)}>
          Reproducir revelado
        </button>
        <button style={btn()} onClick={exportPng} disabled={busy}>
          Exportar PNG
        </button>
      </div>
      <div
        data-testid="avatar-ready"
        data-ready={ready}
        style={{ position: "relative", width: "100%", maxWidth: 1000, height: bare ? "calc(100vh - 32px)" : "min(70vh, 640px)", margin: "0 auto" }}
      >
        {reveal > 0 ? (
          <AvatarReveal key={`${reveal}-${JSON.stringify(spec)}`} spec={spec} playerCode="USP-0042" name="Jugador demo" />
        ) : (
          <Avatar3D spec={spec} pose={pose} onReady={() => setReady(true)} />
        )}
      </div>
      <p style={{ margin: 0, color: "#9BA1A9" }}>{spec.signature}</p>
      {png && (
        <div>
          <p style={{ color: "#9BA1A9" }}>
            PNG: <span data-testid="png-bytes">{png.bytes}</span> bytes
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-testid="png-out" src={png.url} alt="Avatar exportado" style={{ maxWidth: 256, background: "var(--surface)" }} />
        </div>
      )}
    </main>
  );
}
