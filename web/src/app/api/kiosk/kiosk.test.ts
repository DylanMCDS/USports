import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));

import { MemoryKioskStore } from "@/lib/kiosk/memory-store";
import { setKioskStore } from "@/lib/kiosk/store";
import { TURN_MS } from "@/lib/kiosk/types";
import * as pair from "./pair/route";
import * as turn from "./turn/route";
import * as pairingCode from "./[courtId]/pairing-code/route";
import * as status from "./[courtId]/status/route";
import * as heartbeat from "./[courtId]/heartbeat/route";
import * as photo from "./[courtId]/photo/route";

const ORG = "organizer-secret";
const ctx = (courtId: string) => ({ params: Promise.resolve({ courtId }) });
const call = <C>(h: (r: Request, c: C) => Promise<Response> | Response, url: string, init: RequestInit, c?: C) =>
  Promise.resolve(h(new Request(`http://x${url}`, init), c as C));
const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0xff, 0xd9]);
function photoForm(playerCode: string, type = "image/jpeg", bytes: Uint8Array = JPEG) {
  const f = new FormData();
  f.set("player_code", playerCode);
  f.set("photo", new File([bytes as BlobPart], "p", { type }));
  return { method: "POST" as const, body: f };
}
const asPlayer = (id: string | null) => getUser.mockResolvedValue({ data: { user: id ? { id } : null }, error: null });

let store: MemoryKioskStore;

/** Empareja una tablet de `courtId` por HTTP y devuelve su token. */
async function pairTablet(courtId = "court-1") {
  const c = await call(pairingCode.POST, `/api/kiosk/${courtId}/pairing-code`, { method: "POST", headers: { authorization: `Bearer ${ORG}` } }, ctx(courtId));
  const { code } = await c.json();
  const r = await call(pair.POST, "/api/kiosk/pair", json({ code }));
  return (await r.json()).token as string;
}
const tabletHeaders = (token: string) => ({ authorization: `Bearer ${token}` });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));
  vi.stubEnv("WORKER_TOKEN", ORG);
  store = new MemoryKioskStore();
  store.addPlayer("p-ana", "US-AAAA");
  store.addPlayer("p-beto", "US-BBBB");
  setKioskStore(store);
  asPlayer("p-ana");
});
afterEach(() => {
  setKioskStore(null);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("emparejamiento de la tablet", () => {
  it("tablet_pairs_once_with_single_use_code", async () => {
    const made = await call(pairingCode.POST, "/api/kiosk/court-1/pairing-code", { method: "POST", headers: { authorization: `Bearer ${ORG}` } }, ctx("court-1"));
    expect(made.status).toBe(200);
    const { code, expires_at } = await made.json();
    expect(code).toMatch(/^[23456789A-HJKMNP-Z]{4}-[23456789A-HJKMNP-Z]{3}$/);
    expect(new Date(expires_at).getTime()).toBeGreaterThan(Date.now());

    const first = await call(pair.POST, "/api/kiosk/pair", json({ code: code.toLowerCase() }));
    expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.court_id).toBe("court-1");
    expect(typeof body.token).toBe("string");
    expect(body.token.length).toBeGreaterThanOrEqual(32);

    // Sirve una sola vez.
    const second = await call(pair.POST, "/api/kiosk/pair", json({ code }));
    expect(second.status).toBe(400);
    expect(JSON.stringify(await second.json())).not.toContain(body.token);

    // El token queda atado a esa cancha: el latido de otra cancha se rechaza.
    const ok = await call(heartbeat.POST, "/api/kiosk/court-1/heartbeat", { method: "POST", headers: tabletHeaders(body.token) }, ctx("court-1"));
    expect(ok.status).toBe(200);
    const other = await call(heartbeat.POST, "/api/kiosk/court-2/heartbeat", { method: "POST", headers: tabletHeaders(body.token) }, ctx("court-2"));
    expect(other.status).toBe(401);
  });

  it("only the organizer can generate the code", async () => {
    const anon = await call(pairingCode.POST, "/api/kiosk/court-1/pairing-code", { method: "POST" }, ctx("court-1"));
    expect(anon.status).toBe(401);
    const wrong = await call(pairingCode.POST, "/api/kiosk/court-1/pairing-code", { method: "POST", headers: { authorization: "Bearer nope" } }, ctx("court-1"));
    expect(wrong.status).toBe(401);
    const cookie = await call(pairingCode.POST, "/api/kiosk/court-1/pairing-code", { method: "POST", headers: { cookie: `organizer_token=${ORG}` } }, ctx("court-1"));
    expect(cookie.status).toBe(200);
    const none = await call(pairingCode.POST, "/api/kiosk/nope/pairing-code", { method: "POST", headers: { authorization: `Bearer ${ORG}` } }, ctx("nope"));
    expect(none.status).toBe(404);
  });

  it("status_reports_online_from_heartbeat", async () => {
    const before = await call(status.GET, "/api/kiosk/court-1/status", { method: "GET" }, ctx("court-1"));
    expect(await before.json()).toEqual({ paired: false, online: false });
    const token = await pairTablet();
    const on = await call(status.GET, "/api/kiosk/court-1/status", { method: "GET" }, ctx("court-1"));
    expect(await on.json()).toEqual({ paired: true, online: true });
    expect(on.headers.get("cache-control")).toBe("no-store");
    vi.setSystemTime(Date.now() + 60_000);
    const off = await call(status.GET, "/api/kiosk/court-1/status", { method: "GET" }, ctx("court-1"));
    expect(await off.json()).toEqual({ paired: true, online: false });
    await call(heartbeat.POST, "/api/kiosk/court-1/heartbeat", { method: "POST", headers: tabletHeaders(token) }, ctx("court-1"));
    const back = await call(status.GET, "/api/kiosk/court-1/status", { method: "GET" }, ctx("court-1"));
    expect(await back.json()).toEqual({ paired: true, online: true });
  });
});

describe("turnos y foto", () => {
  it("tablet_uploads_only_for_player_in_turn", async () => {
    const token = await pairTablet();
    const headers = tabletHeaders(token);

    // Nadie tiene turno todavía.
    const none = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers }, ctx("court-1"));
    expect(none.status).toBe(403);
    expect(store.stored.size).toBe(0);

    // Ana toma turno; Beto queda en espera.
    const a = await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    expect(await a.json()).toMatchObject({ status: "in_turn", position: 0 });
    asPlayer("p-beto");
    const b = await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    expect(await b.json()).toMatchObject({ status: "waiting", position: 1 });

    // La tablet no puede subir para quien espera, ni para un código que no existe, ni sin token, ni con token de otra cancha.
    const waiting = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-BBBB"), headers }, ctx("court-1"));
    expect(waiting.status).toBe(403);
    const ghost = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-ZZZZ"), headers }, ctx("court-1"));
    expect(ghost.status).toBe(403);
    const noToken = await call(photo.POST, "/api/kiosk/court-1/photo", photoForm("US-AAAA"), ctx("court-1"));
    expect(noToken.status).toBe(401);
    const otherToken = await pairTablet("court-2");
    const wrongCourt = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers: tabletHeaders(otherToken) }, ctx("court-1"));
    expect(wrongCourt.status).toBe(401);
    expect(store.stored.size).toBe(0);

    // Solo se acepta lo que es una imagen.
    const html = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA", "text/html"), headers }, ctx("court-1"));
    expect(html.status).toBe(415);

    // Para Ana, que está en turno, sí: va a `selfies` y su turno avanza.
    const ok = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers }, ctx("court-1"));
    expect(ok.status).toBe(200);
    expect([...store.stored.keys()]).toEqual(["selfies/p-ana/selfie.jpg"]);
    expect(store.selfiePaths.get("p-ana")).toBe("p-ana/selfie.jpg");
    asPlayer("p-ana");
    expect(await (await call(turn.GET, "/api/kiosk/turn?court_id=court-1", { method: "GET" })).json()).toMatchObject({ status: "taken" });
    asPlayer("p-beto");
    expect(await (await call(turn.GET, "/api/kiosk/turn?court_id=court-1", { method: "GET" })).json()).toMatchObject({ status: "in_turn", position: 0 });

    // Una segunda foto de Ana ya no cabe: su turno se acabó.
    const again = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers }, ctx("court-1"));
    expect(again.status).toBe(403);
  });

  it("expired_turn_is_rejected", async () => {
    const token = await pairTablet();
    await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    vi.setSystemTime(Date.now() + TURN_MS + 1_000);
    const late = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers: tabletHeaders(token) }, ctx("court-1"));
    expect(late.status).toBe(410);
    expect(await late.json()).toMatchObject({ error: "turno_vencido" });
    expect(store.stored.size).toBe(0);
    expect(store.selfiePaths.size).toBe(0);
    // El jugador ve que venció y puede pedir otro.
    const view = await call(turn.GET, "/api/kiosk/turn?court_id=court-1", { method: "GET" });
    expect(await view.json()).toMatchObject({ status: "expired" });
    const retry = await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    expect(await retry.json()).toMatchObject({ status: "in_turn" });
  });

  it("a cancelled turn cannot receive a photo", async () => {
    const token = await pairTablet();
    await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    const del = await call(turn.DELETE, "/api/kiosk/turn", { method: "DELETE" });
    expect(del.status).toBe(200);
    const r = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers: tabletHeaders(token) }, ctx("court-1"));
    expect(r.status).toBe(403);
  });

  it("turn requires a signed-in player and a court", async () => {
    asPlayer(null);
    expect((await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }))).status).toBe(401);
    asPlayer("p-ana");
    expect((await call(turn.POST, "/api/kiosk/turn", json({}))).status).toBe(400);
    expect((await call(turn.POST, "/api/kiosk/turn", json({ court_id: "nope" }))).status).toBe(404);
  });
});

describe("la tablet no lee fotos guardadas", () => {
  it("tablet_cannot_read_stored_photos", async () => {
    const token = await pairTablet();
    await call(turn.POST, "/api/kiosk/turn", json({ court_id: "court-1" }));
    const ok = await call(photo.POST, "/api/kiosk/court-1/photo", { ...photoForm("US-AAAA"), headers: tabletHeaders(token) }, ctx("court-1"));
    expect(ok.status).toBe(200);
    // La respuesta no devuelve la ruta, una URL ni los bytes de la foto.
    const text = JSON.stringify(await ok.json());
    expect(text).not.toMatch(/selfie|p-ana|http|storage/i);

    // La ruta de la foto solo acepta POST: no hay con qué leer.
    expect((photo as Record<string, unknown>).GET).toBeUndefined();
    expect((photo as Record<string, unknown>).PUT).toBeUndefined();
    // Ninguna ruta de la tablet descarga ni firma URLs de Storage.
    const root = __dirname;
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name === "route.ts") files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/\.download\(|createSignedUrl|getPublicUrl|storage\.from/);
  });

  it("the migration keeps kiosk tables and photo turns away from anon and authenticated", () => {
    const sql = fs.readFileSync(path.resolve(__dirname, "../../../../../supabase/migrations/0007_photo_turns.sql"), "utf8");
    for (const t of ["kiosk_pairing_codes", "kiosk_devices", "photo_turns"]) {
      expect(sql, t).toMatch(new RegExp(`create table if not exists public\\.${t}\\b`));
      expect(sql, t).toMatch(new RegExp(`alter table public\\.${t} enable row level security`));
    }
    expect(sql).toMatch(/revoke all on public\.kiosk_pairing_codes, public\.kiosk_devices, public\.photo_turns from anon, authenticated/);
    expect(sql).not.toMatch(/grant [^;]*\bon public\.(kiosk_|photo_turns)/);
    expect(sql).toMatch(/create or replace function public\.court_events\(/);
    expect(sql).toMatch(/'photo_requested'/);
    expect(sql).toMatch(/'photo_taken'/);
    expect(sql).not.toMatch(/selfie_path|video_path/);
  });
});
