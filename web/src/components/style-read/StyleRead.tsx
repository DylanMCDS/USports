"use client";

import { useEffect } from "react";
import type { AvatarSpec } from "@/lib/contracts";
import { detectedPieces } from "./pieces";

/** Tiempo que se queda la lectura antes del revelado. */
export const STYLE_HOLD_MS = 1500;

function Swatches({ colors }: { colors: string[] }) {
  if (!colors.length) return null;
  return (
    <span aria-hidden className="flex shrink-0 -space-x-1.5">
      {colors.map((c, i) => (
        <span key={i} className="h-6 w-6 rounded-full border-2 border-surface" style={{ background: c }} />
      ))}
    </span>
  );
}

/** «Leemos tu estilo»: la frase y las piezas detectadas, ~1.5 s antes del revelado. */
export function StyleRead({ spec, onDone, holdMs = STYLE_HOLD_MS }: { spec: AvatarSpec; onDone: () => void; holdMs?: number }) {
  useEffect(() => {
    const id = setTimeout(onDone, holdMs);
    return () => clearTimeout(id);
  }, [onDone, holdMs]);

  return (
    <div data-testid="step-style" className="rise flex flex-1 flex-col gap-6 px-4 pb-8 pt-6">
      <div className="flex flex-col gap-3">
        <p className="text-body font-bold text-text-2">Leemos tu estilo</p>
        <h1 className="num text-h2 font-extrabold uppercase text-text">{spec.signature}</h1>
      </div>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {detectedPieces(spec).map((p) => (
          <li key={p.key} data-testid="style-piece" className="flex items-center gap-4 py-3">
            <span className="w-24 shrink-0 text-body text-text-2">{p.label}</span>
            <span className="flex-1 text-lead font-bold">{p.value}</span>
            <Swatches colors={p.swatches} />
          </li>
        ))}
      </ul>
      <button type="button" onClick={onDone} className="self-start text-body font-bold text-text-2 underline underline-offset-4">
        Ver mi avatar
      </button>
    </div>
  );
}
