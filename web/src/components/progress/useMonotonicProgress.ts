"use client";

import { useState } from "react";

/** Siguiente valor del anillo: acotado a 0-100, ignora NaN y nunca baja del anterior. */
export function advanceProgress(prev: number, next: number): number {
  if (!Number.isFinite(next)) return prev;
  return Math.max(prev, Math.min(100, Math.max(0, next)));
}

/** Progreso que nunca retrocede aunque llegue un valor menor (eventos de Realtime fuera de orden o reintentos). */
export function useMonotonicProgress(value: number): number {
  const [max, setMax] = useState(() => advanceProgress(0, value));
  const next = advanceProgress(max, value);
  if (next !== max) setMax(next); // ajuste durante el render: React lo reaplica sin parpadeo
  return next;
}
