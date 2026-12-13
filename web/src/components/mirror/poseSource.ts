/**
 * De dónde salen las poses: MediaPipe Pose Landmarker en el navegador (cargado de un CDN con versión fija, sin tocar
 * package.json) o, en pruebas, `window.__USPORTS_POSE_SOURCE__` con cuadros grabados. El video nunca sale del equipo:
 * solo se descargan el módulo, el wasm y el modelo.
 */
import type { Landmark } from "./landmarks";

/** @mediapipe/tasks-vision 1.4.0 (Apache-2.0) y el modelo lite versión 1. */
export const TASKS_VISION_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0";
export const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
export const MAX_PEOPLE = 4;

export interface FakePoseSource {
  /** cuadros de landmarks (33 por persona, normalizados), en bucle */
  frames: { people: Landmark[][] }[];
  /** colores de ropa por índice de persona (en vez de leerlos del video) */
  colors?: { top?: string; bottom?: string }[];
  fps?: number;
}

declare global {
  interface Window {
    __USPORTS_POSE_SOURCE__?: FakePoseSource;
  }
}

/** La fuente grabada, solo si una prueba la inyectó antes de cargar la página (no hay forma de activarla por URL). */
export const fakeSource = (): FakePoseSource | null =>
  typeof window !== "undefined" ? (window.__USPORTS_POSE_SOURCE__ ?? null) : null;

export function fakeFrame(src: FakePoseSource, t: number): Landmark[][] {
  const n = src.frames.length;
  if (!n) return [];
  const i = Math.floor(Math.max(0, t) * (src.fps ?? 15)) % n;
  return src.frames[i]?.people ?? [];
}

export interface Detector {
  detect(video: HTMLVideoElement, tMs: number): Landmark[][];
  close(): void;
}

// Tipos mínimos de lo que usamos de tasks-vision (el paquete no está en package.json: el lockfile es del orquestador).
interface PoseLandmarker {
  detectForVideo(video: HTMLVideoElement, tMs: number): { landmarks?: Landmark[][] };
  close(): void;
}
interface TasksVision {
  FilesetResolver: { forVisionTasks(wasmBase: string): Promise<unknown> };
  PoseLandmarker: { createFromOptions(fileset: unknown, opts: unknown): Promise<PoseLandmarker> };
}

// import() de una URL sin que el bundler intente resolverla.
const importUrl = new Function("u", "return import(u)") as (u: string) => Promise<TasksVision>;

export async function loadDetector(): Promise<Detector> {
  const vision = await importUrl(`${TASKS_VISION_URL}/vision_bundle.mjs`);
  const fileset = await vision.FilesetResolver.forVisionTasks(`${TASKS_VISION_URL}/wasm`);
  const make = (delegate: "GPU" | "CPU") =>
    vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
      runningMode: "VIDEO",
      numPoses: MAX_PEOPLE,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  let lm: PoseLandmarker;
  try {
    lm = await make("GPU");
  } catch {
    lm = await make("CPU");
  }
  let lastT = 0;
  return {
    detect: (video, tMs) => {
      // detectForVideo exige marcas de tiempo crecientes
      lastT = Math.max(lastT + 1, Math.round(tMs));
      return lm.detectForVideo(video, lastT).landmarks ?? [];
    },
    close: () => lm.close(),
  };
}
