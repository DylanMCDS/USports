import type { Tracks } from "@/lib/contracts";
import { courtHomography, applyHomography, type Mat3 } from "./homography";
import { buildTrackIndex, feetOf, playersAt, type TrackIndex } from "./interpolate";

/**
 * Precomputed telemetry of the target player(s): court position, smoothed speed and running
 * distance every `STEP` seconds. Positions are in court meters (x across 0..15, y from the baseline).
 * Estimated from the bbox bottom-center through the calibration homography (not exact).
 */
export const STEP = 0.1;
export const TRAIL_SECONDS = 2;
/** Speeds above this are tracking noise (km/h). */
const MAX_PLAUSIBLE_KMH = 36;

export type Telemetry = {
  times: number[];
  pos: ([number, number] | null)[];
  speedKmh: number[];
  distM: number[];
  topKmh: number[];
  H: Mat3;
};

export type TelemetrySample = {
  t: number;
  speedKmh: number;
  distM: number;
  topSpeedKmh: number;
  court: [number, number] | null;
  /** Last TRAIL_SECONDS of positions, oldest first, ending at `court`. */
  trail: [number, number][];
};

export function buildTelemetry(
  tracks: Tracks,
  targetIds: number[],
  corners: ReadonlyArray<{ x: number; y: number }>,
  index: TrackIndex = buildTrackIndex(tracks),
): Telemetry | null {
  let H: Mat3;
  try { H = courtHomography(corners); } catch { return null; }
  const end = index.end;
  const times: number[] = [];
  const pos: Telemetry["pos"] = [];
  for (let t = 0; t <= end + 1e-9; t += STEP) {
    times.push(+t.toFixed(3));
    const p = playersAt(index, t).find((q) => targetIds.includes(q.track_id));
    pos.push(p ? applyHomography(H, feetOf(p.bbox)) : null);
  }
  // speed: central difference over ±0.25 s, clamped
  const half = Math.round(0.25 / STEP);
  const speedKmh = pos.map((_, i) => {
    const a = pos[Math.max(0, i - half)];
    const b = pos[Math.min(pos.length - 1, i + half)];
    if (!a || !b) return 0;
    const dt = (Math.min(pos.length - 1, i + half) - Math.max(0, i - half)) * STEP;
    if (dt <= 0) return 0;
    return Math.min(MAX_PLAUSIBLE_KMH, (Math.hypot(b[0] - a[0], b[1] - a[1]) / dt) * 3.6);
  });
  const distM: number[] = [];
  const topKmh: number[] = [];
  let d = 0;
  let top = 0;
  pos.forEach((p, i) => {
    const prev = pos[i - 1];
    if (p && prev) d += Math.min(Math.hypot(p[0] - prev[0], p[1] - prev[1]), (MAX_PLAUSIBLE_KMH / 3.6) * STEP);
    top = Math.max(top, speedKmh[i]);
    distM.push(d);
    topKmh.push(top);
  });
  return { times, pos, speedKmh, distM, topKmh, H };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function telemetryAt(tel: Telemetry, t: number): TelemetrySample {
  const n = tel.times.length;
  const f = Math.min(n - 1, Math.max(0, t / STEP));
  const i = Math.floor(f);
  const j = Math.min(n - 1, i + 1);
  const k = f - i;
  const a = tel.pos[i];
  const b = tel.pos[j];
  const court: [number, number] | null = a && b ? [lerp(a[0], b[0], k), lerp(a[1], b[1], k)] : a ?? b ?? null;
  const trail: [number, number][] = [];
  const from = Math.max(0, Math.ceil((t - TRAIL_SECONDS) / STEP - 1e-9));
  for (let m = from; m <= i; m++) {
    const p = tel.pos[m];
    if (p) trail.push(p);
  }
  if (court) trail.push(court);
  return {
    t,
    speedKmh: lerp(tel.speedKmh[i], tel.speedKmh[j], k),
    distM: lerp(tel.distM[i], tel.distM[j], k),
    topSpeedKmh: tel.topKmh[j],
    court,
    trail,
  };
}
