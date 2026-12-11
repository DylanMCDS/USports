/**
 * Lógica pura del marcador tipo transmisión. Sin estado global: cada llamada depende solo de (scene, t).
 * Todo número es una estimación por visión.
 */
import type { CourtScene } from "@/lib/contracts/court_scene";

export type Metric = "top_speed" | "distance" | "sprints";

export interface Leader {
  trackId: number;
  label: string;
  /** velocidad suavizada en 1 s, km/h */
  speedKmh: number;
}

export interface RankRow {
  trackId: number;
  label: string;
  /** suavizada en 1 s; null si el jugador no está en cuadro */
  currentKmh: number | null;
  topSpeedKmh: number;
  distanceM: number;
  sprints: number;
  hasBall: boolean;
}

export type ScoreEventKind = "sprint" | "record" | "jump" | "steal";

export interface ScoreEvent {
  kind: ScoreEventKind;
  t: number;
  trackId: number;
  label: string;
  value: number | null;
  text: string;
}

export function smoothedSpeed(_scene: CourtScene, _trackId: number, _t: number): number | null {
  return null;
}

export function fastestNow(_scene: CourtScene, _t: number): Leader | null {
  return null;
}

export function rankAt(_scene: CourtScene, _t: number, _metric: Metric): RankRow[] {
  return [];
}

export function eventsAt(_scene: CourtScene, _t: number): ScoreEvent[] {
  return [];
}
