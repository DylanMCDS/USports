import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  CourtEventSchema,
  avatarPublicUrl,
  subscribeCourtEvents,
  type CourtEvent,
  type FetchCourtEvents,
} from "@/lib/court-events";

const avatarSpec = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../worker/tests/fixtures/avatar_spec.json"), "utf8"),
);
const migration = fs.readFileSync(
  path.resolve(__dirname, "../../../supabase/migrations/0004_court_events.sql"),
  "utf8",
);
/** Cuerpo de la función pública `court_events` (lo que ve la anon key). */
const functionBody = (() => {
  const start = migration.indexOf("create or replace function public.court_events(");
  const end = migration.indexOf("$$;", start);
  return start >= 0 && end > start ? migration.slice(start, end) : "";
})();

const PRIVATE_KEYS = ["selfie_path", "video_path", "tracks_path", "player_id", "user_id", "id", "token", "access_token"];

const joined = (seq: number, court_id = "demo-court"): Record<string, unknown> => ({
  seq,
  kind: "player_joined",
  court_id,
  player_code: "US-AB23",
  alias: "Sebas",
  at: "2026-12-11T18:00:00Z",
});
const avatarReady = (seq: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  seq,
  kind: "avatar_ready",
  court_id: "demo-court",
  player_code: "US-AB23",
  alias: "Sebas",
  avatar_spec: avatarSpec,
  avatar_png_path: "u1/avatar.png",
  at: "2026-12-11T18:00:05Z",
  ...extra,
});

/** Avanza los timers hasta que las promesas pendientes se resuelvan. */
const tick = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};

describe("court events", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("emits_avatar_ready_with_public_avatar_only", async () => {
    const fetchEvents: FetchCourtEvents = vi.fn(async () => [avatarReady(1)]);
    const got: CourtEvent[] = [];
    const stop = subscribeCourtEvents("demo-court", (e) => got.push(e), { fetchEvents });
    await tick(0);
    stop();
    expect(got).toHaveLength(1);
    const ev = got[0];
    expect(ev.kind).toBe("avatar_ready");
    if (ev.kind !== "avatar_ready") throw new Error("kind");
    expect(ev.avatar_png_path).toBe("u1/avatar.png");
    expect(ev.avatar_spec).toEqual(avatarSpec);
    // La función SQL lee el avatar del bucket público y nunca la selfie.
    expect(functionBody).toContain("'avatar_ready'");
    expect(functionBody).toContain("avatar_png_path");
  });

  it("resumes_from_last_seq_without_duplicates", async () => {
    const calls: number[] = [];
    let n = 0;
    const fetchEvents: FetchCourtEvents = vi.fn(async (_court, afterSeq) => {
      calls.push(afterSeq);
      n += 1;
      if (n === 1) return [joined(4), avatarReady(5)];
      if (n === 2) throw new Error("red caída");
      // Tras reconectar el servidor reenvía eventos ya vistos: no se duplican.
      return [avatarReady(5), joined(6)].filter((e) => (e.seq as number) > 3);
    });
    const got: number[] = [];
    const stop = subscribeCourtEvents("demo-court", (e) => got.push(e.seq), {
      fetchEvents,
      lastSeq: 3,
      intervalMs: 2000,
    });
    await tick(0); // 1ª consulta
    await tick(2000); // 2ª consulta: falla
    await tick(10_000); // backoff y reintento
    stop();
    expect(calls[0]).toBe(3);
    // La consulta que falla y la de la reconexión retoman desde el último seq visto (5);
    // después de recibir el 6, las siguientes piden desde 6.
    expect(calls[1]).toBe(5);
    expect(calls[2]).toBe(5);
    expect(calls.slice(3).every((s) => s === 6)).toBe(true);
    expect(got).toEqual([4, 5, 6]);
  });

  it("events_are_scoped_to_their_court", async () => {
    const courts: string[] = [];
    const fetchEvents: FetchCourtEvents = vi.fn(async (court) => {
      courts.push(court);
      return [joined(1, "demo-court"), joined(2, "otra-cancha")];
    });
    const got: CourtEvent[] = [];
    const stop = subscribeCourtEvents("demo-court", (e) => got.push(e), { fetchEvents });
    await tick(0);
    stop();
    expect(courts).toEqual(["demo-court"]);
    expect(got.map((e) => e.court_id)).toEqual(["demo-court"]);
    // La función filtra por la cancha pedida y solo después del último seq.
    expect(functionBody).toMatch(/court_id\s*=\s*court_events\.court_id/);
    expect(functionBody).toMatch(/seq\s*>\s*court_events\.after_seq/);
    expect(migration).toMatch(/grant execute on function public\.court_events\(text, bigint\) to anon/);
  });

  it("payload_has_no_private_fields", async () => {
    // Un payload con campos privados no pasa la validación y no llega al consumidor.
    for (const key of ["selfie_path", "video_path", "player_id", "token"]) {
      expect(CourtEventSchema.safeParse(avatarReady(1, { [key]: "x" })).success, key).toBe(false);
    }
    const fetchEvents: FetchCourtEvents = vi.fn(async () => [
      avatarReady(1, { selfie_path: "u1/selfie.jpg" }),
      avatarReady(2),
    ]);
    const got: CourtEvent[] = [];
    const stop = subscribeCourtEvents("demo-court", (e) => got.push(e), { fetchEvents });
    await tick(0);
    stop();
    expect(got.map((e) => e.seq)).toEqual([2]);
    for (const e of got) for (const k of PRIVATE_KEYS) expect(Object.keys(e)).not.toContain(k);
    // La función pública no menciona columnas privadas ni ids de auth.
    expect(functionBody.length).toBeGreaterThan(0);
    for (const k of ["selfie_path", "video_path", "tracks_path", "auth.uid", "'player_id'"]) {
      expect(functionBody, k).not.toContain(k);
    }
  });
});

describe("avatarPublicUrl", () => {
  it("builds the public avatars bucket url", () => {
    expect(avatarPublicUrl("u1/avatar.png", "https://x.supabase.co/")).toBe(
      "https://x.supabase.co/storage/v1/object/public/avatars/u1/avatar.png",
    );
  });
});
