import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { backoffMs, initialState, reduce, shouldResubscribe, STALL_MS, type TvState } from "../src/components/tv/tvMachine";
import { addChunk, emptyLive, liveScene, newestT, nextPlayhead } from "../src/components/tv/liveBuffer";
import { applyOverrides, resolveCheckinTrack } from "../src/components/tv/roster";
import { getCourtScene, type SceneDb } from "../src/app/api/court/[courtId]/scene/lookup";

// WebGL por software en chromium headless (igual que court3d.spec).
test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
  viewport: { width: 1920, height: 1080 },
});

const COURT = "demo-court";
const STORAGE_URL = "https://storage.mock.usports.test/worker/p1/s1/scene.json";
const NOISE =
  /Download the React DevTools|\[HMR\]|Fast Refresh|THREE\.Clock: This module has been deprecated|GL Driver Message|GPU stall due to ReadPixels/;

type Frame = { t: number; players: unknown[]; ball: unknown };
const fixture = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../src/components/court3d/fixtures/court_scene_small.json"), "utf8"),
) as { frames: Frame[]; players: unknown[]; totals: unknown[]; [k: string]: unknown };

/** Un chunk de CS-027 con el segundo `k` del fixture; el primero (y cada 5) reenvía players[]. */
function chunk(k: number, latencyMs = 1000) {
  const frames = fixture.frames.filter((f) => f.t >= k && f.t < k + 1);
  return {
    chunk: { seq: k, t0: k, frames, ...(k % 5 === 0 ? { players: fixture.players, totals: fixture.totals } : {}) },
    latency_ms: latencyMs,
    stride: 1,
  };
}

async function setup(page: Page, opts: { scene?: boolean; query?: string } = {}) {
  const { scene = true, query = "stall=1500&retry=400" } = opts;
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Realtime, check-ins (CS-028 los alimentará) y Wake Lock simulados: ninguna llamada a la red real.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const rt = {
      count: 0,
      channels: [] as string[],
      subs: [] as ((p: unknown) => void)[],
      subscribe(courtId: string, cb: (p: unknown) => void) {
        rt.count++;
        rt.channels.push(courtId);
        rt.subs.push(cb);
        return () => {
          rt.subs = rt.subs.filter((s) => s !== cb);
        };
      },
      emit(p: unknown) {
        rt.subs.forEach((s) => s(p));
      },
    };
    const ci = {
      subs: [] as ((e: unknown) => void)[],
      subscribe(cb: (e: unknown) => void) {
        ci.subs.push(cb);
        return () => {
          ci.subs = ci.subs.filter((s) => s !== cb);
        };
      },
      emit(e: unknown) {
        ci.subs.forEach((s) => s(e));
      },
    };
    w.__tvRealtime = rt;
    w.__tvCheckin = ci;
    w.__wakeLocks = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          (w.__wakeLocks as number)++;
          return { release: async () => {}, addEventListener() {} };
        },
      },
    });
  });

  let sceneCalls = 0;
  await page.route(`**/api/court/${COURT}/scene`, async (route) => {
    sceneCalls++;
    if (!scene) return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "sin_sesion" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ session_id: "s1", url: STORAGE_URL, expires_in: 300 }) });
  });
  await page.route(STORAGE_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ...fixture, court_id: COURT, session_id: "s1", mode: "replay" }) }),
  );

  await page.goto(`/court/${COURT}/tv?${query}`);
  return {
    sceneCalls: () => sceneCalls,
    problems: () => problems.filter((p) => !NOISE.test(p)),
    emit: (p: unknown) => page.evaluate((x) => (window as never as { __tvRealtime: { emit(p: unknown): void } }).__tvRealtime.emit(x), p),
    checkin: (e: unknown) => page.evaluate((x) => (window as never as { __tvCheckin: { emit(p: unknown): void } }).__tvCheckin.emit(x), e),
    subscribed: () => page.evaluate(() => (window as never as { __tvRealtime: { count: number } }).__tvRealtime.count),
    channels: () => page.evaluate(() => (window as never as { __tvRealtime: { channels: string[] } }).__tvRealtime.channels),
    /** Emite `n` chunks (un segundo de escena cada uno), uno cada `everyMs`; 1000 imita el ritmo real del worker. */
    async pump(from: number, n: number, everyMs = 300, waitAfterLast = true) {
      for (let i = 0; i < n; i++) {
        await page.evaluate((x) => (window as never as { __tvRealtime: { emit(p: unknown): void } }).__tvRealtime.emit(x), chunk(from + i));
        if (waitAfterLast || i < n - 1) await page.waitForTimeout(everyMs);
      }
    },
  };
}

const mode = (page: Page) => page.getByTestId("tv-mode");

test("tv_idle_shows_qr_when_no_scene", async ({ page }) => {
  const tv = await setup(page, { scene: false });
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "waiting");
  await expect(mode(page)).toContainText("En espera");
  const qr = page.getByTestId("tv-qr");
  await expect(qr).toBeVisible();
  await expect(qr).toContainText("Escanea y entra a la cancha");
  await expect(qr.locator("svg")).toBeVisible();
  // la cancha vacía sigue dibujada detrás: nunca un pantallazo negro
  await expect(page.getByTestId("court3d")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  await expect(page.getByTestId("court3d-label")).toHaveCount(0);
  await expect(page.getByText("Repetición")).toHaveCount(0);
  await expect(page.getByTestId("tv-waiting-panel")).toContainText("En espera");
  expect(tv.sceneCalls()).toBeGreaterThan(0);
  // el 404 de «sin sesión lista» es la respuesta esperada, no un fallo
  expect(tv.problems().filter((p) => !/status of 404/.test(p))).toEqual([]);
});

test("tv_replays_last_ready_session", async ({ page }) => {
  const tv = await setup(page);
  const root = page.getByTestId("tv");
  await expect(root).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await expect(mode(page)).toContainText("Repetición");
  const court = page.getByTestId("court3d");
  await expect(court).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  await expect(page.getByTestId("court3d-label")).toHaveCount(4);
  // en bucle: el reloj avanza
  const t0 = Number(await court.getAttribute("data-t"));
  await page.waitForTimeout(1200);
  expect(Number(await court.getAttribute("data-t"))).not.toBe(t0);
  // QR chico siempre a la vista y marcador lateral de 400 px
  await expect(page.getByTestId("tv-qr")).toContainText("Escanea y entra a la cancha");
  const panel = await page.getByTestId("scoreboard").boundingBox();
  expect(Math.round(panel!.width)).toBe(400);
  await expect(page.getByTestId("tv").getByText(/estimado por visión/i).first()).toBeVisible();
  expect([...new Set(await tv.channels())]).toEqual([COURT]); // el modo estricto de React suscribe dos veces en desarrollo
  expect(tv.problems()).toEqual([]);
  await page.screenshot({ path: "test-results/tv-replay.png" });
});

test("tv_switches_to_live_on_chunks", async ({ page }) => {
  const tv = await setup(page, { query: "stall=6000&retry=400" });
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await tv.pump(0, 5, 1000, false); // sin espera tras el último: el lag se mide justo después de emitir
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "live");
  // 1 s medido + 2 s de buffer = ~3 s, la latencia que se ve en pantalla
  await expect(mode(page)).toContainText("En vivo · ~3 s");
  await expect(page.getByTestId("scoreboard")).toContainText("En vivo");
  await expect(page.getByText("En vivo: solo posiciones y poses")).toBeVisible();
  // buffer de 2 s: lo que se anima va ~2 s por detrás del último dato recibido
  // Se mide en una sola lectura, cuando ya se pintó el último chunk (t = 4.9): sin depender del reloj de pared.
  await expect(page.getByTestId("tv")).toHaveAttribute("data-newest", "4.9");
  const lag = await page.getByTestId("tv").evaluate((el) => Number(el.getAttribute("data-newest")) - Number(el.getAttribute("data-playhead")));
  expect(lag).toBeGreaterThan(1.2);
  expect(lag).toBeLessThan(3.2);
  await expect(page.getByTestId("court3d-label")).toHaveCount(4);
  expect(tv.problems()).toEqual([]);
  await page.screenshot({ path: "test-results/tv-live.png" });
});

test("tv_falls_back_to_replay_when_live_stalls", async ({ page }) => {
  const tv = await setup(page, { query: "stall=1500&retry=400" });
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await tv.pump(0, 4);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "live");
  const before = await tv.subscribed();

  // el vivo se calla: vuelve a la repetición, avisa discretamente y reintenta con backoff
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 6000 });
  await expect(page.getByTestId("tv-notice")).toContainText("Sin señal del vivo");
  await expect(page.getByTestId("court3d")).toBeVisible();
  await expect(page.getByTestId("court3d-label")).toHaveCount(4);
  await expect.poll(() => tv.subscribed(), { timeout: 8000 }).toBeGreaterThan(before);

  // y cuando vuelven los datos, regresa al vivo y el aviso se va
  await tv.pump(5, 3);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "live");
  await expect(page.getByTestId("tv-notice")).toHaveCount(0);
  await page.screenshot({ path: "test-results/tv-fallback.png" });
});

test("checked_in_player_replaces_guest_avatar", async ({ page }) => {
  const tv = await setup(page);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await expect(page.getByTestId("court3d-label")).toHaveCount(4);
  const guest = page.locator('[data-testid="court3d-label"][data-track="2"] [data-track-name]');
  await expect(guest).toHaveText(/Jugador \d/);

  // CS-028 alimentará esta fuente; aquí se simula con el gancho inyectable
  await tv.checkin({ track_id: 2, player_code: "US-9ZXA", display_name: "Valeria" });
  const arrival = page.getByTestId("tv-arrival");
  await expect(arrival).toBeVisible();
  await expect(arrival).toContainText("Valeria");
  await expect(arrival).toContainText("US-9ZXA");
  await expect(guest).toHaveText("US-9ZXA");
  // los demás invitados se renumeran: ya nadie se llama «Jugador 3» sin ser invitado
  await expect(page.locator('[data-testid="court3d-label"] [data-track-name]', { hasText: "Jugador 3" })).toHaveCount(0);
  // el mini revelado dura 1.5 s y la tarjeta se retira sola
  await expect(arrival).toHaveCount(0, { timeout: 8000 });
  await expect(guest).toHaveText("US-9ZXA");
  await page.screenshot({ path: "test-results/tv-checkin.png" });
});

test("tv_labels_show_speed_only_for_the_fastest_player", async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await expect(page.getByTestId("court3d-label")).toHaveCount(4);
  await page.waitForTimeout(1200);
  const speeds = await page.getByTestId("court3d-label").evaluateAll((els) =>
    els.map((el) => ({ fastest: el.getAttribute("data-fastest"), shown: getComputedStyle(el.children[1]).display !== "none" })),
  );
  expect(speeds.filter((s) => s.shown).length).toBeLessThanOrEqual(1);
  for (const s of speeds) if (s.fastest === "false") expect(s.shown).toBe(false);
});

test("tv_fullscreen_button_hides_after_first_touch", async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId("tv-fullscreen")).toBeVisible();
  // aunque el navegador rechace la pantalla completa, el botón no se queda sobre la imagen
  await page.evaluate(() => {
    document.documentElement.requestFullscreen = () => Promise.reject(new Error("rechazado"));
  });
  await page.mouse.click(300, 600);
  await expect(page.getByTestId("tv-fullscreen")).toHaveCount(0);
});

test("tv_kiosk_hides_cursor_and_requests_wake_lock", async ({ page }) => {
  await setup(page);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 30_000 });
  await expect(page.getByTestId("tv-fullscreen")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="tv"]')!).cursor)).toBe("none");
  expect(await page.evaluate(() => (window as never as { __wakeLocks: number }).__wakeLocks)).toBeGreaterThan(0);
  const scroll = await page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]);
  expect(scroll[0]).toBeLessThanOrEqual(1080);
  expect(scroll[1]).toBeLessThanOrEqual(1920);
});

test("tv_rejects_invalid_court_id", async ({ page }) => {
  const res = await page.goto("/court/no%20valido!/tv");
  expect(res?.status()).toBe(404);
});

// ---- Máquina de estados (pura) -------------------------------------------------------------------

const run = (s: TvState, ...events: Parameters<typeof reduce>[1][]) => events.reduce((acc, e) => reduce(acc, e), s);

test("machine_walks_waiting_replay_live_lost_replay", () => {
  let s = initialState();
  expect(s.mode).toBe("waiting");
  s = run(s, { type: "replay_loaded" });
  expect(s.mode).toBe("replay");
  s = run(s, { type: "chunk", at: 1000, latencyMs: 1200 });
  expect(s).toMatchObject({ mode: "live", lost: false, latencyMs: 1200 });
  s = run(s, { type: "tick", at: 1000 + STALL_MS - 1 });
  expect(s.mode).toBe("live");
  s = run(s, { type: "tick", at: 1000 + STALL_MS });
  expect(s).toMatchObject({ mode: "replay", lost: true, attempt: 1 });
  s = run(s, { type: "chunk", at: 20_000, latencyMs: 900 });
  expect(s).toMatchObject({ mode: "live", lost: false, attempt: 0, retryAt: null });
});

test("machine_without_replay_falls_back_to_waiting_never_blank", () => {
  let s = run(initialState(), { type: "chunk", at: 0, latencyMs: 800 });
  expect(s.mode).toBe("live");
  s = run(s, { type: "tick", at: STALL_MS });
  expect(s).toMatchObject({ mode: "waiting", lost: true });
});

test("machine_backoff_doubles_and_caps", () => {
  expect([1, 2, 3, 4, 5, 6, 7].map((n) => backoffMs(n))).toEqual([2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000]);
  let s = run(initialState(), { type: "replay_loaded" }, { type: "chunk", at: 0, latencyMs: 500 }, { type: "tick", at: STALL_MS });
  expect(s.retryAt).toBe(STALL_MS + 2000);
  expect(shouldResubscribe(s, STALL_MS + 1999)).toBe(false);
  expect(shouldResubscribe(s, STALL_MS + 2000)).toBe(true);
  s = run(s, { type: "resubscribed", at: STALL_MS + 2000 });
  expect(s).toMatchObject({ attempt: 2, retryAt: STALL_MS + 2000 + 4000 });
  expect(shouldResubscribe(s, STALL_MS + 2000)).toBe(false);
});

test("machine_missing_replay_keeps_live_untouched", () => {
  const live = run(initialState(), { type: "chunk", at: 0, latencyMs: 500 }, { type: "replay_loaded" }, { type: "replay_missing" });
  expect(live.mode).toBe("live");
  expect(run(initialState(), { type: "replay_loaded" }, { type: "replay_missing" }).mode).toBe("waiting");
});

// ---- Ruta de la escena (con una base de datos falsa) ----------------------------------------------

function fakeDb(over: Partial<SceneDb> = {}): SceneDb & { signed: string[] } {
  const signed: string[] = [];
  return {
    signed,
    latestReadyScenePath: async (court) => (court === COURT ? "worker/p1/s1/scene.json" : null),
    latestReadySessionId: async () => "s1",
    signedUrl: async (bucket, p) => {
      signed.push(`${bucket}:${p}`);
      return `https://storage.mock.usports.test/${bucket}/${p}`;
    },
    ...over,
  };
}

test("scene_api_returns_signed_url_of_latest_ready_session", async () => {
  const db = fakeDb();
  const r = await getCourtScene(COURT, db);
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ session_id: "s1", url: "https://storage.mock.usports.test/worker/p1/s1/scene.json" });
  expect(db.signed).toEqual(["worker:p1/s1/scene.json"]);
});

test("scene_api_404_without_ready_session_and_400_for_bad_court", async () => {
  expect((await getCourtScene("otra-cancha", fakeDb())).status).toBe(404);
  expect((await getCourtScene("no valido!", fakeDb())).status).toBe(400);
});

test("scene_api_times_out_instead_of_hanging", async () => {
  const slow = fakeDb({ latestReadyScenePath: () => new Promise(() => {}) });
  const r = await getCourtScene(COURT, slow, { timeoutMs: 50 });
  expect(r.status).toBe(504);
});

// ---- Buffer del vivo y roster (puros) ------------------------------------------------------------

test("live_buffer_merges_chunks_drops_duplicates_and_keeps_roster", () => {
  let buf = emptyLive(COURT);
  const c0 = chunk(0).chunk as never;
  buf = addChunk(buf, c0);
  buf = addChunk(buf, c0); // reenvío: no duplica frames
  buf = addChunk(buf, chunk(1).chunk as never);
  expect(buf.frames.length).toBe(20);
  expect(newestT(buf)).toBeCloseTo(1.9, 5);
  expect(buf.players.length).toBe(4);
  const scene = liveScene(buf);
  expect(scene.mode).toBe("live");
  expect(scene.estimated).toBe(true);
  // un chunk sin players[] no borra el roster
  buf = addChunk(buf, chunk(2).chunk as never);
  expect(buf.players.length).toBe(4);
});

test("live_buffer_playhead_trails_two_seconds_and_resyncs", () => {
  expect(nextPlayhead(null, 0, 5)).toBe(3);
  expect(nextPlayhead(3, 0.5, 5.5)).toBeCloseTo(3.5, 5);
  expect(nextPlayhead(3, 0.5, 3.2)).toBeCloseTo(1.2, 5); // se adelantó al dato: vuelve a 2 s por detrás
  expect(nextPlayhead(3, 0.1, 12)).toBe(10); // desvío grande: se reajusta
  expect(nextPlayhead(null, 0, 1)).toBe(0);
});

test("roster_overrides_replace_the_guest_and_pick_the_first_guest_by_default", () => {
  const scene = JSON.parse(JSON.stringify({ ...fixture, court_id: COURT, session_id: "s1", mode: "replay" }));
  expect(resolveCheckinTrack(scene, { track_id: 3, player_code: "US-AAAA" }, {})).toBe(3);
  expect(resolveCheckinTrack(scene, { player_code: "US-AAAA" }, {})).toBe(2);
  expect(resolveCheckinTrack(scene, { player_code: "US-BBBB" }, { 2: { player_code: "US-AAAA" } })).toBe(3);
  const out = applyOverrides(scene, { 2: { player_code: "US-AAAA", display_name: "Ana" } });
  const p = out.players.find((q: { track_id: number }) => q.track_id === 2);
  expect(p).toMatchObject({ player_code: "US-AAAA", display_name: "Ana", is_registered: true });
});
