"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { storyText } from "./story";
import { useMonotonicProgress } from "./useMonotonicProgress";

export type StoryProgressProps = {
  stage?: string | null;
  /** 0-100; nunca retrocede en pantalla. */
  progress: number;
  status: "processing" | "ready" | "failed";
  /** Detalle técnico del worker: no se muestra, solo indica que algo falló. */
  error?: string | null;
  /** Necesario para reintentar y para enlazar al resumen. */
  sessionId?: string;
  /** Reemplaza el reintento por defecto (`POST /sessions/{id}/process`). */
  onRetry?: () => void | Promise<void>;
};

/** Anillo de progreso con las etapas contadas como historia; maneja el error y el fallo de una etapa secundaria. */
export function StoryProgress({ stage, progress, status, error, sessionId, onRetry }: StoryProgressProps) {
  const value = useMonotonicProgress(progress);
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      if (onRetry) await onRetry();
      else if (sessionId) await fetch(`/sessions/${encodeURIComponent(sessionId)}/process`, { method: "POST" });
    } finally {
      setRetrying(false);
    }
  };

  const secondary = status === "ready" && !!error;
  const failed = status === "failed";
  const text = failed
    ? "No pudimos terminar tu análisis. Puedes intentarlo otra vez."
    : secondary
      ? "Tus números están listos; el video no se pudo armar"
      : storyText(stage);

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <ProgressRing value={secondary ? 100 : value} label="Analizando tu sesión">
        <span className="font-display text-[28px] tabular-nums">{Math.round(secondary ? 100 : value)}%</span>
      </ProgressRing>
      <p role="status" aria-live="polite" className="text-[16px] text-[var(--text)]">
        {text}
      </p>
      {failed && (
        <Button onClick={retry} disabled={retrying}>
          {retrying ? "Reintentando…" : "Reintentar"}
        </Button>
      )}
      {secondary && sessionId && (
        <a href={`/s/${sessionId}`} className="text-[16px] font-bold text-[var(--accent)] underline">
          Ver mi resumen
        </a>
      )}
    </div>
  );
}
