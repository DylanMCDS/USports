"use client";

import clsx from "clsx";
import { useRef } from "react";
import { CORNER_NAMES, moveCorner, pointerToNormalized, type Corners } from "@/components/demo/calibration";

type Props = { thumbUrl: string | null; corners: Corners; onChange: (next: Corners) => void };
const STEP = 0.01;

/** La miniatura de la cámara con el polígono de la cancha y sus 4 esquinas arrastrables (ratón, dedo o flechas). */
export default function SetupEditor({ thumbUrl, corners, onChange }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const points = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(" ");

  const dragTo = (i: number, x: number, y: number) => {
    const el = box.current;
    if (!el) return;
    const p = pointerToNormalized(el.getBoundingClientRect(), x, y);
    onChange(moveCorner(corners, i, p.x, p.y));
  };

  return (
    <div
      ref={box}
      data-testid="court-frame"
      className="relative aspect-video w-full touch-none select-none overflow-hidden rounded-sheet border border-line-strong bg-surface"
    >
      {thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL firmada, no optimizable
        <img data-testid="camera-thumb" src={thumbUrl} alt="Vista actual de la cámara fija" className="absolute inset-0 h-full w-full object-fill" draggable={false} />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-[repeating-linear-gradient(135deg,var(--surface),var(--surface)_14px,var(--bg)_14px,var(--bg)_28px)] px-6 text-center text-body text-text-2">
          Aún no hay una vista de la cámara. Ubica la cancha igual y ajusta cuando llegue la imagen.
        </div>
      )}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <polygon data-testid="corner-polygon" points={points} fill="color-mix(in srgb, var(--glow) 14%, transparent)" stroke="var(--glow)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {corners.map((c, i) => (
        <button
          key={CORNER_NAMES[i]}
          type="button"
          data-testid={`corner-${i}`}
          aria-label={`Esquina ${i + 1}: ${CORNER_NAMES[i]}`}
          className={clsx(
            "absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] active:cursor-grabbing",
          )}
          style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = i;
          }}
          onPointerMove={(e) => {
            if (drag.current === i) dragTo(i, e.clientX, e.clientY);
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            const d = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
            if (!d) return;
            e.preventDefault();
            onChange(moveCorner(corners, i, c.x + d[0], c.y + d[1]));
          }}
        >
          <span className="num grid h-7 w-7 place-items-center rounded-full border-2 border-glow bg-bg/80 text-body font-extrabold text-glow shadow-[var(--shadow)]">{i + 1}</span>
        </button>
      ))}
    </div>
  );
}
