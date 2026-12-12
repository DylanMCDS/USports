"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Highlight } from "@/lib/contracts";

const INTRO_S = 1.5; // worker/usports/reel.py
const MIN_CLIP_S = 0.1; // worker/usports/highlights.py

/** Segundo del reel donde empieza la jugada `index`, o null si esa jugada no está en el reel. */
export function reelOffset(highlights: Highlight[], index: number): number | null {
  if (!highlights[index]?.reel_path) return null;
  let t = INTRO_S;
  for (let i = 0; i < index; i++) {
    const h = highlights[i];
    if (h.reel_path) t += Math.max(h.end_s - h.start_s, MIN_CLIP_S);
  }
  return Math.round(t * 100) / 100;
}

type Ctx = { seek: (t: number) => void; register: (v: HTMLVideoElement | null) => void; lastSeek: number | null };
const ReelCtx = createContext<Ctx | null>(null);

/** Une la curva de intensidad con el reel: tocar una marca salta a ese momento y reproduce. */
export function ReelSeekProvider({ children }: { children: ReactNode }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [lastSeek, setLastSeek] = useState<number | null>(null);
  const register = useCallback((v: HTMLVideoElement | null) => {
    video.current = v;
  }, []);
  const seek = useCallback((t: number) => {
    setLastSeek(t);
    const v = video.current;
    if (!v) return;
    v.currentTime = t;
    void v.play().catch(() => {}); // el navegador puede exigir un gesto: el salto ya quedó hecho
  }, []);
  const value = useMemo(() => ({ seek, register, lastSeek }), [seek, register, lastSeek]);
  return <ReelCtx.Provider value={value}>{children}</ReelCtx.Provider>;
}

/** `null` fuera del proveedor o si no hay reel que reproducir. */
export function useReelSeek(): { seek: (t: number) => void } | null {
  return useContext(ReelCtx);
}

/** 9:16 reel. Graceful empty state when there is no reel or the file fails to load. */
export function ReelPlayer({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  const ctx = useContext(ReelCtx);
  const ok = src && !failed;
  return (
    <div
      data-testid="summary-reel"
      data-seek-t={ctx?.lastSeek ?? undefined}
      className="relative mx-auto aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-tile bg-surface"
    >
      {ok ? (
        <video ref={ctx?.register} src={src} controls playsInline preload="metadata" onError={() => setFailed(true)} className="h-full w-full object-cover" aria-label="Reel de tus mejores jugadas" />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="var(--text-2)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="5" width="18" height="14" rx="3" />
            <path d="M10 9.5v5l4.5-2.5L10 9.5z" />
          </svg>
          <p className="text-lead font-bold">Tu reel aún no está listo</p>
          <p className="text-body text-text-2">Cuando terminemos de montar tus mejores jugadas aparecerá aquí.</p>
        </div>
      )}
    </div>
  );
}
