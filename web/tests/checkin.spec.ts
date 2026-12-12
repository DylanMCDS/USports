import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

// Cámara falsa de Chromium + WebGL por software (el revelado y el PNG usan three).
test.use({
  viewport: { width: 390, height: 844 },
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  },
});

// Por defecto las capturas van a test-results/ (ignorado): si cada corrida reescribiera los PNG versionados de
// docs/shots/, el merge gate vería archivos modificados y mandaría el PR a la cola humana.
// Para actualizar las capturas del repo: SHOTS_DIR=docs/shots/CS-006 npx playwright test tests/checkin.spec.ts
const SHOTS = process.env.SHOTS_DIR
  ? path.resolve(__dirname, "../..", process.env.SHOTS_DIR)
  : path.resolve(__dirname, "../test-results/shots/CS-006");
const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
// PNG de 1x1 para el fallback de subir archivo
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
type Backend = {
  player: Row | null;
  session: Row | null;
  playerInserts: Row[];
  sessionInserts: Row[];
  uploads: string[];
  avatarCalls: number;
  avatarFailuresLeft: number;
  /** cambia el estado de la sesión y lo empuja por Realtime (websocket falso) */
  pushSession(patch: Row): void;
  /** si es true, las lecturas REST de sessions fallan: solo Realtime puede avanzar la pantalla */
  failSessionReads: boolean;
  avatarRequests: { contentType: string; body: Row }[];
  sessionQueries: string[];
};

/** Supabase + /api/avatar simulados: ninguna petición sale a la red real. */
async function mockBackend(page: Page, opts: { avatarFailures?: number } = {}): Promise<Backend> {
  const b: Backend = {
    player: null,
    session: null,
    playerInserts: [],
    sessionInserts: [],
    uploads: [],
    avatarCalls: 0,
    avatarFailuresLeft: opts.avatarFailures ?? 0,
    pushSession: () => {},
    failSessionReads: false,
    avatarRequests: [],
    sessionQueries: [],
  };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const empty = (route: Route) => route.fulfill({ status: 204, headers: CORS });
  const user = { id: UID, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: UID, role: "authenticated", exp: 4_102_444_800, is_anonymous: true }),
  ).toString("base64url")}.firma`;
  const authSession = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: 4_102_444_800, refresh_token: "refresh", user };

  await page.route(/\/(auth|rest|storage)\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "OPTIONS") return empty(route);
    const body = req.postData() ?? "";
    const parse = () => {
      try {
        const v = JSON.parse(body);
        return (Array.isArray(v) ? v[0] : v) as Row;
      } catch {
        return {};
      }
    };
    if (url.pathname.startsWith("/auth/v1/")) {
      if (url.pathname.endsWith("/user")) return json(route, user);
      return json(route, authSession);
    }
    if (url.pathname.startsWith("/storage/v1/")) {
      b.uploads.push(url.pathname.replace("/storage/v1/object/", ""));
      return json(route, { Key: url.pathname, Id: "obj" });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "courts") {
      const id = (url.searchParams.get("id") ?? "").replace("eq.", "");
      return json(route, id === "demo-court" ? [{ id, name: "Cancha demo" }] : []);
    }
    if (table === "players") {
      if (method === "GET") return json(route, b.player ? [b.player] : []);
      if (method === "POST") {
        const row = parse();
        b.playerInserts.push(row);
        b.player = { ...row, player_code: CODE, display_name: "Jugador", avatar_spec: null, selfie_path: null, avatar_png_path: null };
        return json(route, [b.player], 201);
      }
      if (method === "PATCH") {
        b.player = { ...b.player, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.player]) : empty(route);
      }
    }
    if (table === "sessions") {
      if (method === "GET") {
        b.sessionQueries.push(url.search);
        if (b.failSessionReads) return json(route, { message: "lectura bloqueada por el test" }, 503);
        return json(route, b.session ? [b.session] : []);
      }
      if (method === "POST") {
        const row = parse();
        b.sessionInserts.push(row);
        b.session = { id: SESSION_ID, player_id: UID, status: "checked_in", stage: null, progress: 0, error: null, ...row };
        return json(route, [b.session], 201);
      }
      if (method === "PATCH") {
        b.session = { ...b.session, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.session]) : empty(route);
      }
    }
    return json(route, { message: `sin mock para ${method} ${url.pathname}` }, 500);
  });

  // Realtime: websocket falso que acepta los joins y permite empujar cambios de postgres_changes.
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

  await page.route("**/api/avatar", async (route) => {
    b.avatarCalls += 1;
    const req = route.request();
    b.avatarRequests.push({ contentType: req.headers()["content-type"] ?? "", body: req.postDataJSON() as Row });
    if (b.avatarFailuresLeft > 0) {
      b.avatarFailuresLeft -= 1;
      return json(route, { error: "El servicio de avatares falló. Intenta de nuevo.", retryable: true }, 502);
    }
    return json(route, { avatar_spec: SPEC });
  });
  // El resumen se renderiza en el servidor y consultaría Supabase de verdad: se sustituye el documento.
  await page.route(/\/s\/[0-9a-f-]{36}(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Resumen simulado</h1>" }),
  );
  return b;
}

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

test("checkin_creates_player_code", async ({ page }) => {
  const b = await mockBackend(page);
  await page.goto("/c/demo-court");
  const code = page.getByTestId("player-code");
  await expect(code).toHaveText(CODE);
  expect(b.playerInserts).toHaveLength(1);
  expect(b.playerInserts[0]).toMatchObject({ id: UID });
  // el código lo genera la base de datos: el cliente nunca lo envía
  expect(b.playerInserts[0]).not.toHaveProperty("player_code");
  await expect(page.getByTestId("step-camera")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tomar foto" })).toBeEnabled();

  // al recargar se reutiliza el jugador, sin crear otro
  await page.reload();
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  expect(b.playerInserts).toHaveLength(1);
});

test("camera_denied_falls_back_to_upload", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  const b = await mockBackend(page);
  await page.goto("/c/demo-court");
  const denied = page.getByTestId("camera-denied");
  await expect(denied).toBeVisible();
  await expect(denied).toContainText("No pudimos abrir la cámara");
  await expect(denied).toContainText(/permiso/i);
  await shot(page, "02-camara-denegada");

  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("photo-preview")).toBeVisible();
  await page.getByRole("button", { name: "Usar esta foto" }).click();
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  expect(b.uploads.some((u) => u.startsWith(`selfies/${UID}/`))).toBe(true);
  expect(b.avatarCalls).toBe(1);
});

test("avatar_error_offers_retry", async ({ page }) => {
  const b = await mockBackend(page, { avatarFailures: 1 });
  await page.goto("/c/demo-court");
  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await page.getByRole("button", { name: "Usar esta foto" }).click();
  const err = page.getByTestId("step-error");
  await expect(err).toContainText("El servicio de avatares falló");
  await shot(page, "05-error-con-reintento");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  expect(b.avatarCalls).toBe(2);
  expect(b.uploads.filter((u) => u.startsWith("selfies/"))).toHaveLength(1); // la foto no se vuelve a subir
});

test("full_checkin_flow_reaches_on_court_screen", async ({ page }) => {
  const b = await mockBackend(page);
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await expect(page.getByTestId("camera-video")).toBeVisible();
  await expect.poll(() => page.getByTestId("camera-video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  await shot(page, "01-camara");

  await page.getByRole("button", { name: "Tomar foto" }).click();
  await expect(page.getByTestId("countdown")).toHaveText("3");
  await shot(page, "03-cuenta-regresiva");
  await expect(page.getByTestId("photo-preview")).toBeVisible({ timeout: 10_000 });
  await shot(page, "04-revision");
  await page.getByRole("button", { name: "Usar esta foto" }).click();

  const reveal = page.getByTestId("step-reveal");
  await expect(reveal).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.waitForTimeout(3500); // termina el revelado antes de la captura
  await shot(page, "06-revelado");
  expect(b.uploads.some((u) => u.startsWith(`selfies/${UID}/`))).toBe(true);
  // /api/avatar recibe JSON con la ruta de la foto, nunca la foto en multipart
  expect(b.avatarRequests).toHaveLength(1);
  expect(b.avatarRequests[0].contentType).toContain("application/json");
  expect(b.avatarRequests[0].body).toEqual({ selfie_path: expect.stringMatching(new RegExp(`^${UID}/selfie\\.`)) });

  await page.getByRole("button", { name: "Entrar a la cancha" }).click();
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Estás en cancha" })).toBeVisible();
  expect(b.player).toMatchObject({ avatar_spec: SPEC });
  expect(String(b.player?.avatar_png_path)).toBe(`${UID}/avatar.png`);
  expect(b.uploads).toContain(`avatars/${UID}/avatar.png`);
  expect(b.sessionInserts).toEqual([{ court_id: "demo-court" }]);
  await page.waitForTimeout(1500);
  await shot(page, "07-en-cancha");

  // Realtime: sin lecturas REST de sessions, solo el websocket puede avanzar la pantalla
  b.failSessionReads = true;
  await page.waitForTimeout(3500); // un ciclo de sondeo completo fallando
  b.pushSession({ status: "processing", stage: "Siguiendo a los jugadores", progress: 40 });
  await expect(page.getByTestId("oncourt-status")).toContainText("Procesando", { timeout: 15_000 });
  await page.waitForTimeout(1000);
  await shot(page, "08-procesando");

  // y cuando queda lista, lleva al resumen
  b.pushSession({ status: "ready", progress: 100 });
  await page.waitForURL(new RegExp(`/s/${SESSION_ID}$`), { timeout: 15_000 });
});

test("reload_while_processing_resumes_without_new_session", async ({ page }) => {
  const b = await mockBackend(page);
  b.player = { id: UID, player_code: CODE, display_name: "Jugador", avatar_spec: SPEC, selfie_path: `${UID}/selfie.jpg`, avatar_png_path: `${UID}/avatar.png` };
  b.session = { id: SESSION_ID, player_id: UID, status: "processing", stage: "Siguiendo a los jugadores", progress: 40, error: null, started_at: new Date().toISOString() };
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("oncourt-status")).toContainText("Procesando");
  expect(b.sessionInserts).toHaveLength(0);
  // la búsqueda cubre las tres etapas activas y solo las últimas 3 h
  const q = decodeURIComponent(b.sessionQueries[0]);
  expect(q).toContain("status=in.(checked_in,recording,processing)");
  const since = Date.parse(q.match(/started_at=gte\.([^&]+)/)![1]);
  expect(Date.now() - since).toBeGreaterThan(3 * 3600_000 - 60_000);
  expect(Date.now() - since).toBeLessThan(3 * 3600_000 + 60_000);
});

test("qr_screen_points_to_checkin", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/court/demo-court/qr");
  await expect(page.getByText("Escanea y entra a la cancha")).toBeVisible();
  const qr = page.getByTestId("qr-code");
  await expect(qr).toBeVisible();
  await expect(page.getByTestId("qr-url")).toContainText("/c/demo-court");
  await page.screenshot({ path: path.join(SHOTS, "00-pantalla-qr.png") });
});
