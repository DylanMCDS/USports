import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const getUser = vi.fn();
const download = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ storage: { from: () => ({ download }) } }),
}));

import { POST, maxDuration } from "./route";
import { setClaudeClientFactory } from "@/lib/claude/client";

const spec = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../../../worker/tests/fixtures/avatar_spec.json"), "utf8"),
);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

function reply(payload: unknown, stop_reason = "end_turn") {
  const create = vi.fn().mockResolvedValue({ stop_reason, content: [{ type: "text", text: JSON.stringify(payload) }] });
  setClaudeClientFactory(() => ({ beta: { messages: { create } } }));
  return create;
}

function photoRequest() {
  const form = new FormData();
  form.set("photo", new File([JPEG], "me.jpg", { type: "image/jpeg" }));
  return new Request("http://x/api/avatar", { method: "POST", body: form });
}

beforeEach(() => {
  getUser.mockResolvedValue({ data: { user: { id: "uid-1" } }, error: null });
});
afterEach(() => {
  setClaudeClientFactory(null);
  vi.clearAllMocks();
});

describe("POST /api/avatar", () => {
  it("declares maxDuration 60", () => {
    expect(maxDuration).toBe(60);
  });

  it("returns_avatar_spec_for_full_body_photo", async () => {
    const create = reply({ person_visible: true, full_body: true, spec });
    const res = await POST(photoRequest());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ avatar_spec: spec });
    expect(create).toHaveBeenCalledOnce();
  });

  it("accepts selfie_path owned by the caller and rejects foreign paths", async () => {
    reply({ person_visible: true, full_body: true, spec });
    download.mockResolvedValue({ data: new Blob([JPEG]), error: null });
    const ok = await POST(
      new Request("http://x/api/avatar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selfie_path: "uid-1/a.jpg" }) }),
    );
    expect(ok.status).toBe(200);
    expect(download).toHaveBeenCalledWith("uid-1/a.jpg");
    const bad = await POST(
      new Request("http://x/api/avatar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selfie_path: "uid-2/a.jpg" }) }),
    );
    expect(bad.status).toBe(403);
  });

  it("requires a session", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "x" } });
    reply({ person_visible: true, full_body: true, spec });
    expect((await POST(photoRequest())).status).toBe(401);
  });

  it("rejects_photo_without_person_with_422", async () => {
    reply({ person_visible: false, full_body: false, spec });
    const res = await POST(photoRequest());
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/cuerpo entero/i);
  });

  it("handles_refusal_as_retryable_502", async () => {
    reply({}, "refusal");
    const res = await POST(photoRequest());
    expect(res.status).toBe(502);
    expect((await res.json()).retryable).toBe(true);
  });
});
