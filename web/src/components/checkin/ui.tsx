import type { ReactNode } from "react";

/** Zona inferior pegajosa con la acción principal (una sola por pantalla, DESIGN.md). */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 mt-auto bg-gradient-to-t from-bg from-70% to-transparent px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-6">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3">{children}</div>
    </div>
  );
}

/** Silueta de cuerpo entero que guía el encuadre. */
export function Silhouette({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 240" className={className} fill="none" aria-hidden>
      <g stroke="var(--glow)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 6" opacity=".9">
        <circle cx="60" cy="26" r="15" />
        <path d="M43 52 Q60 46 77 52 L84 104 L77 106 L72 76 L71 130 L76 222 L63 222 L60 150 L57 222 L44 222 L49 130 L48 76 L43 106 L36 104 Z" />
      </g>
    </svg>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={`ring-spin h-6 w-6 ${className ?? ""}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
