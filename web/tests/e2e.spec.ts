import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * CS-016 · Demo de punta a punta: /demo -> sesión ready -> resumen (métricas, reel, tarjeta) -> /court/demo-court/tv.
 *
 * Sin `E2E_BASE_URL` corre en modo LOCAL SIMULADO: Supabase (auth, rest, storage, TUS, Realtime), /api/avatar,
 * /api/demo/process y la escena de la cancha se simulan con page.route y los fixtures del repo; ninguna petición
 * sale a la red real y el resumen se sirve con la fixture del worker (`?fixture=1`).
 * Con `E2E_BASE_URL=https://...` corre contra producción SIN mocks, con el paquete de ejemplo de worker/example
 * (foto y video reales; tarda lo que tarde el pipeline). Esa corrida la hace una persona con servicios reales.
 */
const PROD_URL = process.env.E2E_BASE_URL?.replace(/\/$/, "");
const PROD = !!PROD_URL;
const COURT = "demo-court";

test.use({
  viewport: { width: 1280, height: 900 },
  ...(PROD ? { baseURL: PROD_URL, channel: process.env.E2E_CHANNEL ?? "chrome" } : {}), // el video de ejemplo es H.264: Chrome, no el Chromium de pruebas
  launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
});

const NOISE =
  /Download the React DevTools|\[HMR\]|Fast Refresh|THREE\.Clock: This module has been deprecated|GL Driver Message|GPU stall due to ReadPixels/;
const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const SCENE_URL = "https://storage.mock.usports.test/worker/p1/s1/scene.json";
const ROOT = path.resolve(__dirname, "..");
const SPEC = JSON.parse(readFileSync(path.join(ROOT, "src/components/avatar/fixtures/default.json"), "utf8"));
const SCENE = JSON.parse(readFileSync(path.join(ROOT, "src/components/court3d/fixtures/court_scene_small.json"), "utf8")) as {
  players: unknown[];
  [k: string]: unknown;
};
const EXAMPLE = path.resolve(ROOT, "../worker/example");
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "*",
};

type Row = Record<string, unknown>;
type Backend = { session: Row | null; sceneSessions: string[]; pushSession(patch: Row): void };

/** Supabase, /api/avatar, /api/demo/process, el resumen y la escena de la cancha simulados (solo modo local). */
async function mockBackend(page: Page): Promise<Backend> {
  const b: Backend = { session: null, sceneSessions: [], pushSession: () => {} };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const user = { id: UID, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: UID, role: "authenticated", exp: 4_102_444_800, is_anonymous: true }),
  ).toString("base64url")}.firma`;
  const authSession = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: 4_102_444_800, refresh_token: "refresh", user };
  let player: Row | null = null;

  await page.route(/\/(auth|rest|storage)\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.startsWith("/auth/v1/")) return json(route, url.pathname.endsWith("/user") ? user : authSession);
    if (url.pathname.startsWith("/storage/v1/")) {
      if (method === "POST") return json(route, { url: `${url.pathname.replace("/storage/v1", "")}?token=tok` });
      return json(route, { Key: url.pathname });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "players") {
      if (method === "GET") return json(route, player ? [player] : []);
      if (method === "POST") {
        player = { id: UID, player_code: "US-K7M2", avatar_spec: null, selfie_path: null, avatar_png_path: null };
        return json(route, [player], 201);
      }
      player = { ...player, ...(JSON.parse(req.postData() ?? "{}") as Row) };
      return route.fulfill({ status: 204, headers: CORS });
    }
    if (table === "sessions") return json(route, b.session ? [b.session] : []);
    return json(route, { message: `sin mock para ${method} ${url.pathname}` }, 500);
  });

  // Subida resumible (TUS)
  const tus = { ...CORS, "tus-resumable": "1.0.0" };
  let received = 0;
  await page.route("**/storage/v1/upload/resumable**", async (route) => {
    const req = route.request();
    const m = req.method();
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (m === "POST") {
      received = 0;
      return route.fulfill({ status: 201, headers: { ...tus, location: "http://127.0.0.1:54321/storage/v1/upload/resumable/obj1" } });
    }
    if (m === "PATCH") {
      received += req.postDataBuffer()?.length ?? 0;
      return route.fulfill({ status: 204, headers: { ...tus, "upload-offset": String(received) } });
    }
    return route.fulfill({ status: 200, headers: { ...tus, "upload-offset": String(received) } });
  });

  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    let join: { topic: string; ref: unknown } | null = null;
    let arrays = false;
    const send = (topic: string, event: string, payload: unknown, ref: unknown = null) =>
      ws.send(JSON.stringify(arrays ? [null, ref, topic, event, payload] : { topic, event, payload, ref }));
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      arrays = Array.isArray(m);
      const [topic, event, payload, ref] = arrays ? [m[2], m[3], m[4], m[1]] : [m.topic, m.event, m.payload, m.ref];
      if (event === "phx_join") {
        join = { topic, ref };
        const cfg = (payload?.config?.postgres_changes ?? []) as Row[];
        send(topic, "phx_reply", { status: "ok", response: { postgres_changes: cfg.map((c, i) => ({ ...c, id: i + 1 })) } }, ref);
      } else if (event === "heartbeat") {
        send("phoenix", "phx_reply", { status: "ok", response: {} }, ref);
      }
    });
    b.pushSession = (patch) => {
      b.session = { ...b.session, ...patch };
      if (!join) return;
      send(join.topic, "postgres_changes", {
        ids: [1],
        data: { schema: "public", table: "sessions", type: "UPDATE", commit_timestamp: new Date().toISOString(), columns: [], record: b.session, old_record: {}, errors: null },
      });
    };
  });

  await page.route("**/api/avatar", (route) => json(route, { avatar_spec: SPEC }));
  await page.route("**/api/demo/process", (route) => {
    b.session = { id: SESSION_ID, player_id: UID, status: "processing", stage: "download", progress: 2, error: null, tracks_path: null };
    return json(route, { session_id: SESSION_ID }, 202);
  });
  // El resumen se renderiza en el servidor y consultaría Supabase: se sirve con la fixture del worker (`?fixture=1`).
  await page.route(/\/s\/[0-9a-f-]{36}(\?.*)?$/, (route) => {
    const u = new URL(route.request().url());
    u.searchParams.set("fixture", "1");
    return route.continue({ url: u.toString() });
  });
  // La cancha virtual: el último resumen ready de la cancha de demostración es la sesión recién terminada.
  await page.route(`**/api/court/${COURT}/scene`, (route) => {
    b.sceneSessions.push(String(b.session?.id ?? ""));
    return json(route, { session_id: b.session?.id, url: SCENE_URL, expires_in: 300 });
  });
  await page.route(SCENE_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ ...SCENE, court_id: COURT, session_id: SESSION_ID, mode: "replay" }),
    }),
  );
  return b;
}

/** Realtime y Wake Lock de la TV (CS-027/028) simulados: sin red real ni pantalla que mantener encendida. */
async function stubTvBrowserApis(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__tvRealtime = { subscribe: () => () => {}, emit() {} };
    w.__tvCheckin = { subscribe: () => () => {}, emit() {} };
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => ({ release: async () => {}, addEventListener() {} }) } });
  });
}

const fileFor = (name: string) => path.join(EXAMPLE, name);

test("demo_end_to_end_reaches_ready_summary", async ({ page, request }) => {
  test.setTimeout(PROD ? 25 * 60_000 : 180_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const b = PROD ? null : await mockBackend(page);

  // 1. /demo: foto -> avatar
  await page.goto("/demo");
  await expect(page.getByTestId("photo-input")).toBeEnabled({ timeout: 30_000 });
  if (PROD) await page.getByTestId("photo-input").setInputFiles(fileFor("photo.jpg"));
  else await page.getByTestId("photo-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("demo-reveal")).toBeVisible({ timeout: PROD ? 120_000 : 30_000 });
  await page.getByRole("button", { name: "Continuar" }).click();

  // 2. video -> calibración -> analizar
  await expect(page.getByTestId("video-input")).toBeEnabled();
  if (PROD) await page.getByTestId("video-input").setInputFiles(fileFor("video.mp4"));
  else {
    // el Chromium de pruebas no decodifica H.264: contenido webm con nombre y tipo de mp4
    const buffer = readFileSync(path.join(ROOT, "public/demo/fixture-court.webm"));
    await page.getByTestId("video-input").setInputFiles({ name: "partido.mp4", mimeType: "video/mp4", buffer });
  }
  await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: PROD ? 300_000 : 30_000 });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByTestId("calibrate")).toBeVisible();
  await expect(page.locator("[data-testid^='corner-']")).toHaveCount(4);
  await page.getByRole("button", { name: "Analizar" }).click();
  await expect(page.getByTestId("demo-progress")).toBeVisible();

  // 3. el pipeline avanza y la sesión llega a ready
  if (b) {
    const stage = page.getByTestId("demo-stage");
    await expect(async () => {
      b.pushSession({ status: "processing", stage: "metrics", progress: 70 });
      await expect(stage).toHaveText("Midiendo tu velocidad…", { timeout: 800 });
    }).toPass({ timeout: 15_000 });
    await expect(async () => {
      b.pushSession({ status: "ready", stage: "upload", progress: 100 });
      await expect(page).toHaveURL(new RegExp(`/s/${SESSION_ID}$`), { timeout: 800 });
    }).toPass({ timeout: 15_000 });
  } else {
    await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/, { timeout: 20 * 60_000 });
  }
  const sessionId = /\/s\/([0-9a-f-]{36})/.exec(page.url())![1];
  const fixtureQ = PROD ? "" : "&fixture=1";

  // 4. resumen: métricas no nulas, reel reproducible, tarjeta compartible
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  const stats = page.getByTestId("summary-stats");
  await stats.scrollIntoViewIfNeeded();
  await expect(stats).toBeVisible();
  await expect(async () => {
    const numbers = ((await stats.innerText()).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(",", ".")));
    expect(numbers.length).toBeGreaterThanOrEqual(4);
    expect(numbers.filter((n) => n > 0).length).toBeGreaterThanOrEqual(4); // el conteo animado ya terminó: ninguna métrica en 0
  }).toPass({ timeout: 15_000 });
  await expect(page.getByTestId("summary-heatmap")).toBeVisible();
  const reel = page.getByTestId("summary-reel").locator("video");
  await expect(reel).toHaveCount(1);
  expect(await reel.getAttribute("src")).toBeTruthy();
  await expect(reel).toBeVisible();
  await expect(page.getByTestId("summary-share")).toBeVisible();
  await expect(page.getByRole("button", { name: "Compartir mi resumen" })).toBeEnabled();
  const card = await request.get(`/api/share/${sessionId}?format=story${fixtureQ}`);
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
  const png = await card.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);

  // 5. la TV de la cancha reproduce esa sesión, con todos los jugadores y el marcador
  await stubTvBrowserApis(page);
  await page.goto(`/court/${COURT}/tv?stall=60000`);
  await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", "replay", { timeout: 60_000 });
  await expect(page.getByTestId("court3d")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
  expect(await page.getByTestId("court3d-label").count()).toBeGreaterThanOrEqual(PROD ? 1 : SCENE.players.length);
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  if (b) expect(b.sceneSessions.at(-1)).toBe(SESSION_ID); // la escena que pidió la TV es la de la sesión recién lista
  expect(problems.filter((p) => !/status of 404/.test(p))).toEqual([]);
});
