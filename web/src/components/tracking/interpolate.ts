import type { Tracks } from "@/lib/contracts";

/**
 * Interpolation of track positions between the worker's 10-15 fps frames so an overlay
 * redrawn at video / display rate (30-60 fps) looks fluid.
 */

export type BBox = [number, number, number, number]; // x, y, w, h normalized, top-left
type Keypoint = [number, number, number];

export type TrackSample = { t: number; bbox: BBox; conf: number; keypoints?: Keypoint[] };
/** track_id -> samples sorted by time. */
export type TrackIndex = {
  fps: number;
  byId: Map<number, TrackSample[]>;
  /** Largest time covered by any frame. */
  end: number;
};

export type PlayerAt = {
  track_id: number;
  bbox: BBox;
  conf: number;
  /** true when the box was computed between two samples (not a raw frame). */
  interpolated: boolean;
};

export type InterpolateOptions = {
  /** Largest hole (seconds) bridged by interpolation. Default: 3 frame periods. */
  maxGap?: number;
};

export function buildTrackIndex(tracks: Tracks): TrackIndex {
  const byId = new Map<number, TrackSample[]>();
  let end = 0;
  for (const f of tracks.frames) {
    end = Math.max(end, f.t);
    for (const p of f.players) {
      const list = byId.get(p.track_id) ?? [];
      list.push({ t: f.t, bbox: p.bbox as BBox, conf: p.conf, keypoints: p.keypoints as Keypoint[] | undefined });
      byId.set(p.track_id, list);
    }
  }
  for (const list of byId.values()) list.sort((a, b) => a.t - b.t);
  return { fps: tracks.fps, byId, end };
}

/** Index of the last sample with sample.t <= t (or -1). */
function floorIndex(s: TrackSample[], t: number): number {
  let lo = 0;
  let hi = s.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

const EPS = 1e-6;

/** Box of one track at time t, or null if the track is absent (outside its range or across a gap). */
export function sampleTrack(
  samples: TrackSample[],
  t: number,
  fps: number,
  opts: InterpolateOptions = {},
): { bbox: BBox; conf: number; interpolated: boolean } | null {
  const maxGap = opts.maxGap ?? 3 / fps;
  const i = floorIndex(samples, t);
  const a = samples[i];
  const b = samples[i + 1];
  if (a && Math.abs(a.t - t) < EPS) return { bbox: a.bbox, conf: a.conf, interpolated: false };
  // Before the first / after the last sample: hold for up to one frame period, then disappear.
  if (!a) return b && b.t - t <= 1 / fps ? { bbox: b.bbox, conf: b.conf, interpolated: false } : null;
  if (!b) return t - a.t <= 1 / fps ? { bbox: a.bbox, conf: a.conf, interpolated: false } : null;
  if (b.t - a.t > maxGap) {
    // gap: hold the nearest sample only for a very short time
    const hold = 0.5 / fps;
    if (t - a.t <= hold) return { bbox: a.bbox, conf: a.conf, interpolated: false };
    if (b.t - t <= hold) return { bbox: b.bbox, conf: b.conf, interpolated: false };
    return null;
  }
  const k = (t - a.t) / (b.t - a.t);
  const bbox = a.bbox.map((v, n) => v + (b.bbox[n] - v) * k) as BBox;
  return { bbox, conf: a.conf + (b.conf - a.conf) * k, interpolated: true };
}

/** Every player visible at time t, interpolated. */
export function playersAt(index: TrackIndex, t: number, opts: InterpolateOptions = {}): PlayerAt[] {
  const out: PlayerAt[] = [];
  for (const [track_id, samples] of index.byId) {
    const s = sampleTrack(samples, t, index.fps, opts);
    if (s) out.push({ track_id, ...s });
  }
  return out;
}

/** Bottom-center of a bbox (where the feet touch the floor), normalized. */
export const feetOf = (b: BBox): [number, number] => [b[0] + b[2] / 2, b[1] + b[3]];
