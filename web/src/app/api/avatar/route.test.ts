import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const getUser = vi.fn();
const download = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ storage: { from: () => ({ download }) } }),
}));

import { POST, maxDuration } from "./route";
import { Anthropic, setClaudeClientFactory } from "@/lib/claude/client";
import sharp from "sharp";

const spec = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../../../worker/tests/fixtures/avatar_spec.json"), "utf8"),
);
let JPEG: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
  JPEG = new Uint8Array(await sharp({ create: { width: 64, height: 128, channels: 3, background: "#369" } }).jpeg().toBuffer());
});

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

  it("uses_the_bearer_session_when_safari_sent_no_cookie", async () => {
    reply({ person_visible: true, full_body: true, spec });
    const form = new FormData();
    form.set("photo", new File([JPEG], "me.jpg", { type: "image/jpeg" }));
    const res = await POST(new Request("http://x/api/avatar", { method: "POST", headers: { authorization: "Bearer jwt-123" }, body: form }));
    expect(res.status).toBe(200);
    expect(getUser).toHaveBeenCalledWith("jwt-123");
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

  it("422 when person_visible is false even if full_body is true", async () => {
    reply({ person_visible: false, full_body: true, spec });
    expect((await POST(photoRequest())).status).toBe(422);
  });

  it("resizes the image sent to Claude to <= 1568 px", async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#c33" } }).jpeg().toBuffer();
    const create = reply({ person_visible: true, full_body: true, spec });
    const form = new FormData();
    form.set("photo", new File([new Uint8Array(big)], "big.jpg", { type: "image/jpeg" }));
    const res = await POST(new Request("http://x/api/avatar", { method: "POST", body: form }));
    expect(res.status).toBe(200);
    const data = create.mock.calls[0][0].messages[0].content[0].source.data as string;
    const meta = await sharp(Buffer.from(data, "base64")).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1568);
    expect(meta.format).toBe("jpeg");
  });

  it("413 when photo exceeds 4.5 MB", async () => {
    reply({ person_visible: true, full_body: true, spec });
    const form = new FormData();
    form.set("photo", new File([new Uint8Array(4.5 * 1024 * 1024 + 1)], "x.jpg", { type: "image/jpeg" }));
    expect((await POST(new Request("http://x/api/avatar", { method: "POST", body: form }))).status).toBe(413);
  });

  it("415 for non-image bytes", async () => {
    reply({ person_visible: true, full_body: true, spec });
    const form = new FormData();
    form.set("photo", new File([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])], "x.bin"));
    expect((await POST(new Request("http://x/api/avatar", { method: "POST", body: form }))).status).toBe(415);
  });

  it("403 for path traversal without downloading", async () => {
    reply({ person_visible: true, full_body: true, spec });
    const res = await POST(
      new Request("http://x/api/avatar", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selfie_path: "uid-1/../uid-2/x" }) }),
    );
    expect(res.status).toBe(403);
    expect(download).not.toHaveBeenCalled();
  });

  it("400 for malformed multipart", async () => {
    const res = await POST(
      new Request("http://x/api/avatar", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=zz" }, body: "garbage" }),
    );
    expect(res.status).toBe(400);
  });

  it("500 in Spanish when the API key is missing", async () => {
    setClaudeClientFactory(() => {
      throw new Error("Falta la variable de entorno ANTHROPIC_API_KEY");
    });
    const res = await POST(photoRequest());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/servidor/i);
  });

  const failWith = (err: unknown) =>
    setClaudeClientFactory(() => ({ beta: { messages: { create: vi.fn().mockRejectedValue(err) } } }));

  it("maps APIError to 502 retryable", async () => {
    failWith(Anthropic.APIError.generate(500, {}, "boom", new Headers()));
    const res = await POST(photoRequest());
    expect(res.status).toBe(502);
    expect((await res.json()).retryable).toBe(true);
  });

  it("maps RateLimitError to 429 retryable", async () => {
    failWith(Anthropic.APIError.generate(429, {}, "slow", new Headers()));
    const res = await POST(photoRequest());
    expect(res.status).toBe(429);
    expect((await res.json()).retryable).toBe(true);
  });

  it("maps APIConnectionError to 504 retryable", async () => {
    failWith(new Anthropic.APIConnectionError({ message: "down" }));
    const res = await POST(photoRequest());
    expect(res.status).toBe(504);
    expect((await res.json()).retryable).toBe(true);
  });
});
