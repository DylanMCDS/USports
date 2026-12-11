"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AvatarSpec } from "@/lib/contracts";
import Avatar3D from "./Avatar3D";
import { FINAL_FRAME, REVEAL_DURATION, revealFrame, type RevealFrame } from "./reveal";

export interface AvatarRevealProps {
  spec: AvatarSpec;
  /** nombre mostrado al final; por defecto la firma del look */
  name?: string;
  playerCode?: string;
  onDone?: () => void;
  className?: string;
}

/** Secuencia de ~3 s: silueta, barrido de luz, color por prendas, pose final con nombre y código. Saltable. */
export default function AvatarReveal({ spec, name, playerCode, onDone, className }: AvatarRevealProps) {
  const ref = useRef<RevealFrame | null>(null);
  const [done, setDone] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [label, setLabel] = useState(0);
  const [started, setStarted] = useState(false);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });
  const reduced = useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  const finish = useCallback(() => {
    ref.current = FINAL_FRAME;
    setCelebrate(true);
    setLabel(1);
    setDone((d) => {
      if (!d) doneRef.current?.();
      return true;
    });
  }, []);

  // reduced motion: estado final estático, sin secuencia
  useEffect(() => {
    if (reduced) {
      ref.current = { ...FINAL_FRAME, celebrate: false };
      return;
    }
    if (!started) return;
    const t0 = performance.now();
    let raf = 0;
    let cel = false;
    let lastLabel = -1;
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      const f = revealFrame(t);
      ref.current = f;
      if (f.celebrate !== cel) {
        cel = f.celebrate;
        setCelebrate(cel);
      }
      const l = Math.round(f.label * 20) / 20;
      if (l !== lastLabel) {
        lastLabel = l;
        setLabel(l);
      }
      if (t >= REVEAL_DURATION) {
        finish();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [started, reduced, finish]);

  const isDone = done || reduced;
  const labelK = reduced ? 1 : label;
  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", minHeight: 320 }}
      data-reveal-done={isDone}
      onClick={() => !isDone && finish()}
    >
      <Avatar3D spec={spec} pose={celebrate ? "celebrate" : "idle"} revealRef={ref} onReady={() => setStarted(true)} />
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 16,
          textAlign: "center",
          opacity: labelK,
          transform: `translateY(${(1 - labelK) * 12}px)`,
          pointerEvents: "none",
          color: "var(--text, #F4F1EA)",
        }}
      >
        {playerCode && (
          <div
            style={{
              fontFamily: '"Big Shoulders Display", Impact, "Arial Narrow", sans-serif',
              fontWeight: 800,
              fontSize: 50,
              lineHeight: 1,
              letterSpacing: "0.02em",
              color: "var(--glow, #FFD7A8)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {playerCode}
          </div>
        )}
        <div style={{ fontSize: 16, marginTop: 4, color: "var(--text-2, #9BA1A9)" }}>{name ?? spec.signature}</div>
      </div>
      {!isDone && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            padding: "8px 14px",
            borderRadius: 10,
            border: "1px solid var(--line, #262B33)",
            background: "transparent",
            color: "var(--text-2, #9BA1A9)",
            cursor: "pointer",
            minHeight: 44,
          }}
        >
          Saltar
        </button>
      )}
    </div>
  );
}
