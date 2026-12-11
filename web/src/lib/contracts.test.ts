import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  AvatarSpecSchema,
  TracksSchema,
  SessionMetricsSchema,
  RecapSchema,
  HighlightSchema,
  CourtCalibrationSchema,
} from "@/lib/contracts";

const fixtures = path.resolve(__dirname, "../../../worker/tests/fixtures");
const load = (...p: string[]) => JSON.parse(fs.readFileSync(path.join(fixtures, ...p), "utf8"));

describe("zod parses shared fixtures", () => {
  it("avatar_spec", () => {
    expect(AvatarSpecSchema.safeParse(load("avatar_spec.json")).success).toBe(true);
  });
  it("avatar_specs variants", () => {
    const files = fs.readdirSync(path.join(fixtures, "avatar_specs")).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const f of files) {
      expect(AvatarSpecSchema.safeParse(load("avatar_specs", f)).success, f).toBe(true);
    }
  });
  it("tracks_small", () => {
    const r = TracksSchema.safeParse(load("tracks_small.json"));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.frames).toHaveLength(30);
  });
  it("session_metrics", () => {
    expect(SessionMetricsSchema.safeParse(load("session_metrics.json")).success).toBe(true);
  });
  it("recap", () => {
    expect(RecapSchema.safeParse(load("recap.json")).success).toBe(true);
  });
  it("highlights", () => {
    const items = load("highlights.json");
    expect(items.length).toBeGreaterThanOrEqual(3);
    for (const h of items) expect(HighlightSchema.safeParse(h).success).toBe(true);
  });
  it("calibration", () => {
    expect(CourtCalibrationSchema.safeParse(load("calibration.json")).success).toBe(true);
  });
});

describe("zod rejects invalid data", () => {
  it("bad hex, extra keys, short bullets", () => {
    const a = load("avatar_spec.json");
    expect(AvatarSpecSchema.safeParse({ ...a, skin_tone: "brown" }).success).toBe(false);
    expect(AvatarSpecSchema.safeParse({ ...a, extra: 1 }).success).toBe(false);
    const r = load("recap.json");
    expect(RecapSchema.safeParse({ ...r, bullets: r.bullets.slice(0, 2) }).success).toBe(false);
  });
});

describe("zod matches JSON schemas", () => {
  it("top-level keys equal schema properties", () => {
    const contracts = path.resolve(__dirname, "../../../contracts");
    const pairs: [string, { shape: Record<string, unknown> }][] = [
      ["avatar_spec", AvatarSpecSchema],
      ["tracks", TracksSchema],
      ["session_metrics", SessionMetricsSchema],
      ["highlight", HighlightSchema],
      ["recap", RecapSchema],
      ["calibration", CourtCalibrationSchema],
    ];
    for (const [name, zs] of pairs) {
      const js = JSON.parse(fs.readFileSync(path.join(contracts, `${name}.schema.json`), "utf8"));
      expect(Object.keys(zs.shape).sort(), name).toEqual(Object.keys(js.properties).sort());
    }
  });
});
