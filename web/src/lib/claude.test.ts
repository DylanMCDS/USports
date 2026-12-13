import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

import { analyzeAvatar, avatarRequestSchema } from "@/lib/claude/avatar";
import type { ClaudeClient } from "@/lib/claude/client";

const spec = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../worker/tests/fixtures/avatar_spec.json"), "utf8"),
);

function fakeClient(payload: unknown, stop_reason = "end_turn") {
  const create = vi.fn().mockResolvedValue({
    stop_reason,
    content: [{ type: "text", text: JSON.stringify(payload) }],
  });
  return { client: { beta: { messages: { create } } } as ClaudeClient, create };
}

const image = { base64: "AAAA", mediaType: "image/jpeg" as const };

describe("analyzeAvatar", () => {
  it("sends_json_schema_output_config", async () => {
    const { client, create } = fakeClient({ person_visible: true, full_body: true, spec });
    await analyzeAvatar(client, image);
    const args = create.mock.calls[0][0];
    expect(args.model).toBe("claude-opus-5-5");
    expect(args.output_config.format.type).toBe("json_schema");
    expect(args.output_config.effort).toBe("medium");
    expect(args.fallbacks).toBe("default");
    expect(args.betas).toContain("server-side-fallback-2026-07-01");
    expect(args).not.toHaveProperty("temperature");
    expect(args).not.toHaveProperty("thinking");
    const schema = args.output_config.format.schema;
    expect(schema.required).toEqual(["person_visible", "full_body", "spec"]);
    expect(schema.properties.spec.properties.skin_tone).toBeDefined();
    expect(schema.$defs.hex).toBeDefined();
    expect(JSON.stringify(schema)).not.toMatch(/"pattern"|"minLength"/);
    expect(args.messages[0].content[0]).toMatchObject({ type: "image", source: { type: "base64", data: "AAAA" } });
    expect(avatarRequestSchema()).toEqual(schema);
  });

  it("returns the validated spec for a full body photo", async () => {
    const { client } = fakeClient({ person_visible: true, full_body: true, spec });
    expect(await analyzeAvatar(client, image)).toEqual({ kind: "ok", spec });
  });

  it("flags photos without a full body person", async () => {
    const { client } = fakeClient({ person_visible: true, full_body: false, spec });
    expect(await analyzeAvatar(client, image)).toEqual({ kind: "no_full_body" });
  });

  it("maps refusal and invalid output", async () => {
    expect((await analyzeAvatar(fakeClient({}, "refusal").client, image)).kind).toBe("refusal");
    const bad = fakeClient({ person_visible: true, full_body: true, spec: { ...spec, skin_tone: "rojo" } });
    expect((await analyzeAvatar(bad.client, image)).kind).toBe("invalid");
  });
});

describe("avatarRequestSchema (CS-077)", () => {
  it("claude_request_schema_omits_body", () => {
    const root = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../../contracts/avatar_spec.schema.json"), "utf8"),
    );
    expect(root.properties.body).toBeDefined();
    const req = avatarRequestSchema() as { properties: { spec: { properties: Record<string, unknown>; required: string[] } } };
    const specSchema = req.properties.spec;
    expect(specSchema.properties).not.toHaveProperty("body");
    expect(specSchema.required).not.toContain("body");
    expect(specSchema.properties.skin_tone).toBeDefined();
    expect(Object.keys(specSchema.properties).sort()).toEqual(
      Object.keys(root.properties).filter((k) => k !== "body").sort(),
    );
  });
});
