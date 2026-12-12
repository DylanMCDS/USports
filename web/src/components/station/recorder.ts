import type { Segment } from "./uploader";

export const SEGMENT_MS = 2000;

/** Formato que el navegador sabe grabar: WebM donde se pueda, MP4 en Safari. */
export function pickFormat(): { mimeType?: string; ext: "webm" | "mp4" } {
  const MR = typeof MediaRecorder === "undefined" ? undefined : MediaRecorder;
  for (const [mimeType, ext] of [
    ["video/webm;codecs=vp8", "webm"],
    ["video/webm", "webm"],
    ["video/mp4", "mp4"],
  ] as const) {
    if (MR?.isTypeSupported(mimeType)) return { mimeType, ext };
  }
  return { ext: "webm" };
}

/**
 * Graba tramos completos y autónomos: un `MediaRecorder` nuevo por tramo (con `start(timeslice)` solo el primer
 * trozo lleva el encabezado y los demás no se pueden abrir solos). Devuelve la función que detiene todo.
 */
export function recordSegments(stream: MediaStream, segmentMs: number, onSegment: (s: Segment) => void): () => void {
  const { mimeType, ext } = pickFormat();
  let stopped = false;
  let current: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const begin = () => {
    if (stopped) return;
    const t0Ms = Date.now();
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    current = rec;
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => {
      if (chunks.length > 0) onSegment({ t0Ms, endedAt: Date.now(), blob: new Blob(chunks, { type: `video/${ext}` }), ext });
      begin();
    };
    rec.start();
    timer = setTimeout(() => rec.state !== "inactive" && rec.stop(), segmentMs);
  };

  begin();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (current && current.state !== "inactive") current.stop();
  };
}
