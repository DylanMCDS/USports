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
  CourtSceneSchema,
  CourtSceneChunkSchema,
  COURT_POSE_KEYS,
  claudeSchema,
} from "@/lib/contracts";
import { JOINT_KEYS } from "@/components/avatar/poses";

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

describe("session_metrics null (no medido)", () => {
  const nullable = ["jumps", "max_jump_cm", "shots_estimated", "top_speed_kmh"];
  it("null_fixture_validates_in_zod_and_pydantic", () => {
    const raw = load("session_metrics_unmeasured.json");
    for (const k of nullable) expect(raw[k], k).toBeNull();
    expect(SessionMetricsSchema.safeParse(raw).success).toBe(true);
    // nada más acepta null
    for (const k of Object.keys(SessionMetricsSchema.shape)) {
      if (nullable.includes(k)) continue;
      expect(SessionMetricsSchema.safeParse({ ...raw, [k]: null }).success, k).toBe(false);
    }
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

describe("claudeSchema", () => {
  const contracts = path.resolve(__dirname, "../../../contracts");
  const names = ["avatar_spec", "tracks", "session_metrics", "highlight", "recap", "calibration"];
  const banned = ["minLength", "maxLength", "pattern", "minimum", "maximum", "exclusiveMinimum", "uniqueItems", "maxItems", "const", "$schema", "$id"];

  const keysDeep = (n: unknown, acc: string[] = [], inProps = false): string[] => {
    if (Array.isArray(n)) n.forEach((x) => keysDeep(x, acc));
    else if (n && typeof n === "object") {
      for (const [k, v] of Object.entries(n)) {
        if (!inProps) acc.push(k);
        keysDeep(v, acc, !inProps && (k === "properties" || k === "$defs"));
      }
    }
    return acc;
  };

  it("removes unsupported keywords but keeps structure", () => {
    for (const name of names) {
      const js = JSON.parse(fs.readFileSync(path.join(contracts, `${name}.schema.json`), "utf8"));
      const out = claudeSchema(js);
      const keys = keysDeep(out);
      for (const b of banned) expect(keys, `${name}:${b}`).not.toContain(b);
      expect(out.required).toEqual(js.required);
      expect(Object.keys(out.properties)).toEqual(Object.keys(js.properties));
      expect(out.additionalProperties).toBe(false);
    }
  });

  it("keeps enums, turns const into enum and does not mutate the input", () => {
    const js = JSON.parse(fs.readFileSync(path.join(contracts, "session_metrics.schema.json"), "utf8"));
    const before = JSON.stringify(js);
    const out = claudeSchema(js);
    expect(out.properties.estimated).toEqual({ enum: [true] });
    expect(out.properties.heatmap.properties.cols).toEqual({ enum: [14] });
    expect(JSON.stringify(js)).toBe(before);
    const av = claudeSchema(JSON.parse(fs.readFileSync(path.join(contracts, "avatar_spec.schema.json"), "utf8")));
    expect(av.properties.hair.properties.style.enum).toContain("braids");
    expect(av.$defs).toBeDefined();
  });
});

describe("supabase server modules", () => {
  it("can be imported in node and fail clearly without env", async () => {
    const admin = await import("@/lib/supabase/admin");
    const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => admin.createAdminClient()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    if (saved !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = saved;
  });
});

describe("court_scene", () => {
  it("zod_and_pydantic_parse_court_scene: zod parsea la fixture compartida", () => {
    const r = CourtSceneSchema.safeParse(load("court_scene_small.json"));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.frames).toHaveLength(100);
      expect(r.data.players.filter((p) => p.is_registered)).toHaveLength(1);
      expect(r.data.fps).toBe(10);
    }
  });
  it("rechaza fuera de cancha, fps distinto y estimated falso", () => {
    const s = load("court_scene_small.json");
    const out = structuredClone(s);
    out.frames[0].players[0].x = 29;
    expect(CourtSceneSchema.safeParse(out).success).toBe(false);
    expect(CourtSceneSchema.safeParse({ ...s, fps: 25 }).success).toBe(false);
    expect(CourtSceneSchema.safeParse({ ...s, estimated: false }).success).toBe(false);
    expect(CourtSceneSchema.safeParse({ ...s, extra: 1 }).success).toBe(false);
  });
  it("pose_keys_match_avatar_joints", () => {
    const expected = JOINT_KEYS.filter((k) => k !== "breath" && k !== "hop").sort();
    expect([...COURT_POSE_KEYS].sort()).toEqual(expected);
    const js = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../contracts/court_scene.schema.json"), "utf8"));
    expect(Object.keys(js.$defs.pose.properties).sort()).toEqual(expected);
    expect(Object.keys(js.properties).sort()).toEqual(Object.keys(CourtSceneSchema.shape).sort());
  });
  it("chunk_schema_rejects_frames_without_seq", () => {
    const s = load("court_scene_small.json");
    const chunk = { seq: 3, t0: 0, frames: s.frames.slice(0, 5) };
    expect(CourtSceneChunkSchema.safeParse(chunk).success).toBe(true);
    expect(CourtSceneChunkSchema.safeParse({ ...chunk, players: s.players.slice(0, 1) }).success).toBe(true);
    expect(CourtSceneChunkSchema.safeParse({ t0: 0, frames: chunk.frames }).success).toBe(false);
    expect(CourtSceneChunkSchema.safeParse({ ...chunk, seq: -1 }).success).toBe(false);
    expect(CourtSceneChunkSchema.safeParse({ ...chunk, frames: [] }).success).toBe(false);
  });
  it("rootY está en metros: rechaza 3.0", () => {
    const s = load("court_scene_small.json");
    s.frames[0].players[0].pose.rootY = 3.0;
    expect(CourtSceneSchema.safeParse(s).success).toBe(false);
  });
  it("chunk: players y totals opcionales pero no null", () => {
    const s = load("court_scene_small.json");
    const chunk = { seq: 0, t0: 0, frames: s.frames.slice(0, 2) };
    expect(CourtSceneChunkSchema.safeParse({ ...chunk, players: null }).success).toBe(false);
    expect(CourtSceneChunkSchema.safeParse({ ...chunk, totals: null }).success).toBe(false);
  });
});

describe("avatar body (CS-077)", () => {
  const rootSchema = () =>
    JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../contracts/avatar_spec.schema.json"), "utf8"));

  it("avatar_spec_accepts_optional_body", () => {
    const a = load("avatar_spec.json");
    for (const body of ["blocky", "round"]) {
      const r = AvatarSpecSchema.safeParse({ ...a, body });
      expect(r.success, body).toBe(true);
      if (r.success) expect(r.data.body).toBe(body);
    }
  });

  it("avatar_spec_without_body_still_valid", () => {
    const a = load("avatar_spec.json");
    expect(a).not.toHaveProperty("body");
    const r = AvatarSpecSchema.safeParse(a);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.body).toBeUndefined();
    const js = rootSchema();
    expect(js.properties.body).toBeDefined();
    expect(js.required).not.toContain("body");
  });

  it("avatar_spec_rejects_unknown_body", () => {
    expect(rootSchema().properties.body.enum).toEqual(["blocky", "round"]);
    const a = load("avatar_spec.json");
    for (const body of ["athletic", "", null, 1]) {
      expect(AvatarSpecSchema.safeParse({ ...a, body }).success, String(body)).toBe(false);
    }
  });

  it("court_scene_keeps_avatar_body", () => {
    const s = load("court_scene_small.json");
    s.players[0].avatar_spec.body = "round";
    const r = CourtSceneSchema.safeParse(s);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.players[0].avatar_spec.body).toBe("round");
      expect(r.data.players[1].avatar_spec.body).toBeUndefined();
    }
  });
});
