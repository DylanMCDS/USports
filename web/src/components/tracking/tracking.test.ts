import { describe, expect, it } from "vitest";
import fixture from "../../../public/demo/fixture-tracks.json";
import calibration from "../../../public/demo/fixture-calibration.json";
import { TracksSchema } from "@/lib/contracts";
import { applyHomography, computeHomography, projectToCourt } from "./homography";
import { buildTrackIndex, playersAt } from "./interpolate";
import { buildTelemetry, telemetryAt } from "./telemetry";

const tracks = TracksSchema.parse(fixture);
const index = buildTrackIndex(tracks);

describe("homography", () => {
  it("maps the four calibration corners onto the half court", () => {
    const c = calibration.corners.map((p) => [p.x, p.y] as [number, number]);
    const H = computeHomography(c, [[0, 0], [15, 0], [15, 14], [0, 14]]);
    const out = c.map((p) => applyHomography(H, p));
    const want = [[0, 0], [15, 0], [15, 14], [0, 14]];
    out.forEach((o, i) => {
      expect(o[0]).toBeCloseTo(want[i][0], 6);
      expect(o[1]).toBeCloseTo(want[i][1], 6);
    });
  });
  it("puts the middle of the image strip inside the court", () => {
    const [x, y] = projectToCourt(calibration.corners, 0.5, 0.6)!;
    expect(x).toBeGreaterThan(5);
    expect(x).toBeLessThan(10);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(14);
  });
});

describe("interpolate", () => {
  it("lerps bboxes halfway between two track frames", () => {
    const a = tracks.frames[2].players.find((p) => p.track_id === 3)!.bbox;
    const b = tracks.frames[3].players.find((p) => p.track_id === 3)!.bbox;
    const t = (tracks.frames[2].t + tracks.frames[3].t) / 2;
    const p = playersAt(index, t).find((q) => q.track_id === 3)!;
    expect(p.interpolated).toBe(true);
    p.bbox.forEach((v, i) => expect(v).toBeCloseTo((a[i] + b[i]) / 2, 9));
  });
  it("returns the exact sample on a frame time and nothing after a long gap", () => {
    const f = tracks.frames[4];
    const p = playersAt(index, f.t).find((q) => q.track_id === 5)!;
    expect(p.bbox).toEqual(f.players.find((q) => q.track_id === 5)!.bbox);
    expect(playersAt(index, 60)).toEqual([]);
  });
  it("does not bridge gaps larger than maxGap", () => {
    const sparse = buildTrackIndex({
      ...tracks,
      frames: [tracks.frames[0], { ...tracks.frames[29], t: 2.0 }],
    });
    expect(playersAt(sparse, 1.0).length).toBe(0);
    expect(playersAt(sparse, 1.0, { maxGap: 5 }).length).toBeGreaterThan(0);
  });
});

describe("telemetry", () => {
  const tel = buildTelemetry(tracks, [3], calibration.corners)!;
  it("computes a plausible speed, distance and a 2 s trail", () => {
    const s = telemetryAt(tel, 2.5);
    expect(s.speedKmh).toBeGreaterThan(0);
    expect(s.speedKmh).toBeLessThan(40);
    expect(s.distM).toBeGreaterThan(0);
    expect(s.trail.length).toBeGreaterThan(5);
    expect(s.topSpeedKmh).toBeGreaterThanOrEqual(s.speedKmh);
  });
});
