import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const getUser = vi.fn();
const download = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ download }) } }) }));

import { POST } from "@/app/api/avatar/route";
import { setClaudeClientFactory } from "./client";
import { EXAMPLE_PHOTO_SHA256, ModelOutputError, RECORDED_AVATAR_SPEC, demoModeOn, parseAvatarSpec, recordedAvatarFor } from "./recorded";

const EX = path.resolve(__dirname, "../../../../worker/example");
const examplePhoto = fs.readFileSync(path.join(EX, "photo.jpg"));
const sha = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

let otherJpeg: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
  otherJpeg = new Uint8Array(await sharp({ create: { width: 64, height: 128, channels: 3, background: "#369" } }).jpeg().toBuffer());
});
beforeEach(() => getUser.mockResolvedValue({ data: { user: { id: "uid-1" } }, error: null }));
afterEach(() => {
  vi.unstubAllEnvs();
  setClaudeClientFactory(null);
});

function request(bytes: Uint8Array) {
  const form = new FormData();
  form.set("photo", new File([bytes as BlobPart], "me.jpg", { type: "image/jpeg" }));
  return new Request("http://x/api/avatar", { method: "POST", body: form });
}

function liveClaude(spec: unknown) {
  const create = vi.fn().mockResolvedValue({
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify({ person_visible: true, full_body: true, spec }) }],
  });
  setClaudeClientFactory(() => ({ beta: { messages: { create } } }));
  return create;
}

describe("recorded", () => {
  it("recording_matches_worker_example_bundle", () => {
    expect(EXAMPLE_PHOTO_SHA256).toBe(sha(examplePhoto));
    expect(RECORDED_AVATAR_SPEC).toEqual(JSON.parse(fs.readFileSync(path.join(EX, "avatar_spec.json"), "utf8")));
  });

  it("invalid_model_output_is_rejected_by_schema", () => {
    expect(() => parseAvatarSpec({ ...RECORDED_AVATAR_SPEC, build: "enorme" })).toThrow(ModelOutputError);
    expect(() => parseAvatarSpec("no es json")).toThrow(ModelOutputError);
    expect(parseAvatarSpec(RECORDED_AVATAR_SPEC)).toEqual(RECORDED_AVATAR_SPEC);
  });

  it("demo_mode_returns_recorded_answer_marked_demo_data", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const create = liveClaude(RECORDED_AVATAR_SPEC);
    const res = await POST(request(new Uint8Array(examplePhoto)));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.demo_data).toBe(true);
    expect(body.avatar_spec).toEqual(RECORDED_AVATAR_SPEC);
    expect(create).not.toHaveBeenCalled(); // sin red
    expect(recordedAvatarFor(sha(examplePhoto))).not.toBeNull();
  });

  it("new_input_never_returns_recording_when_demo_mode_off", async () => {
    // Foto del ejemplo, pero sin DEMO_MODE: sale de Claude, no de la grabación.
    const fresh = { ...RECORDED_AVATAR_SPEC, signature: "Salida propia de Claude" };
    const create = liveClaude(fresh);
    const res = await POST(request(new Uint8Array(examplePhoto)));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(create).toHaveBeenCalledTimes(1);
    expect(body.demo_data).toBeUndefined();
    expect(body.avatar_spec.signature).toBe("Salida propia de Claude");
    expect(demoModeOn()).toBe(false);
  });

  it("demo_mode_with_new_photo_still_goes_to_claude", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const create = liveClaude({ ...RECORDED_AVATAR_SPEC, signature: "Foto nueva" });
    const res = await POST(request(otherJpeg));
    expect(create).toHaveBeenCalledTimes(1);
    expect((await res.json()).avatar_spec.signature).toBe("Foto nueva");
    expect(recordedAvatarFor(sha(otherJpeg))).toBeNull();
  });

  it("demo_mode_recognizes_example_photo_sent_by_selfie_path", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const create = liveClaude(RECORDED_AVATAR_SPEC);
    download.mockResolvedValue({ data: new Blob([new Uint8Array(examplePhoto)]), error: null });
    const req = (p: string) =>
      new Request("http://x/api/avatar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selfie_path: p }) });
    const res = await POST(req("uid-1/selfie.jpg"));
    expect(res.status).toBe(200);
    expect((await res.json()).demo_data).toBe(true);
    expect(create).not.toHaveBeenCalled();
    // ruta ajena: la puerta no la responde con la grabación
    download.mockClear();
    const foreign = await POST(req("otro/selfie.jpg"));
    expect(foreign.status).toBe(403);
  });
});
