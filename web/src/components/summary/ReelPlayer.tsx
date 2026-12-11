"use client";

import { useState } from "react";

/** 9:16 reel. Graceful empty state when there is no reel or the file fails to load. */
export function ReelPlayer({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  const ok = src && !failed;
  return (
    <div data-testid="summary-reel" className="relative mx-auto aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-tile bg-surface">
      {ok ? (
        <video src={src} controls playsInline preload="metadata" onError={() => setFailed(true)} className="h-full w-full object-cover" aria-label="Reel de tus mejores jugadas" />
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
