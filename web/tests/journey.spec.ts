import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Browser, type Page, type Route } from "@playwright/test";

// CS-046: recorridos completos del jugador. Cámara falsa de Chromium + WebGL por software (el revelado usa three).
// Supabase, /api/avatar, /api/demo/process, la RPC court_events y el resumen están simulados: nada sale a la red real.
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
test.setTimeout(120_000);

const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
const VIDEO = readFileSync(path.resolve(__dirname, "../public/demo/fixture-court.webm"));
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
  uploads: string[];
  avatarRequests: Row[];
  processRequests: Row[];
  pushSession(patch: Row): void;
};

/** Supabase (auth, REST, storage, TUS, Realtime), /api/avatar, /api/demo/process y el resumen simulados. */
async function mockBackend(page: Page): Promise<Backend> {
  const b: Backend = { player: null, session: null, uploads: [], avatarRequests: [], processRequests: [], pushSession: () => {} };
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
    const parse = () => {
      try {
        const v = JSON.parse(req.postData() ?? "");
        return (Array.isArray(v) ? v[0] : v) as Row;
      } catch {
        return {};
      }
    };
    if (url.pathname.startsWith("/auth/v1/")) return json(route, url.pathname.endsWith("/user") ? user : authSession);
    if (url.pathname.startsWith("/storage/v1/")) {
      b.uploads.push(url.pathname.replace("/storage/v1/object/", ""));
      // createSignedUploadUrl lee {url}; las subidas leen {Key}
      return json(route, { Key: url.pathname, Id: "obj", url: `${url.pathname.replace("/storage/v1", "")}?token=tok` });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "courts") {
      const id = (url.searchParams.get("id") ?? "").replace("eq.", "");
      return json(route, id === "demo-court" ? [{ id, name: "Cancha demo" }] : []);
    }
    if (table === "players") {
      if (method === "GET") return json(route, b.player ? [b.player] : []);
      if (method === "POST") {
        b.player = { ...parse(), id: UID, player_code: CODE, display_name: "Jugador", avatar_spec: null, selfie_path: null, avatar_png_path: null };
        return json(route, [b.player], 201);
      }
      if (method === "PATCH") {
        b.player = { ...b.player, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.player]) : empty(route);
      }
    }
    if (table === "sessions") {
      if (method === "GET") return json(route, b.session ? [b.session] : []);
      if (method === "POST") {
        b.session = { id: SESSION_ID, player_id: UID, status: "checked_in", stage: null, progress: 0, error: null, started_at: new Date().toISOString(), ...parse() };
        return json(route, [b.session], 201);
      }
      if (method === "PATCH") {
        b.session = { ...b.session, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.session]) : empty(route);
      }
    }
    return json(route, { message: `sin mock para ${method} ${url.pathname}` }, 500);
  });

  // Subida resumible (TUS) del video de la demo
  const tus = { ...CORS, "tus-resumable": "1.0.0" };
  let received = 0;
  await page.route("**/storage/v1/upload/resumable**", async (route) => {
    const req = route.request();
    const m = req.method();
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (m === "POST") {
      const meta = Object.fromEntries((req.headers()["upload-metadata"] ?? "").split(",").map((kv) => kv.trim().split(" ")));
      const bucket = Buffer.from(meta.bucketName ?? "", "base64").toString();
      b.uploads.push(`${bucket}/${Buffer.from(meta.objectName ?? "", "base64").toString()}`);
      received = 0;
      return route.fulfill({ status: 201, headers: { ...tus, location: "http://127.0.0.1:54321/storage/v1/upload/resumable/obj1" } });
    }
    if (m === "PATCH") {
      received += req.postDataBuffer()?.length ?? 0;
      return route.fulfill({ status: 204, headers: { ...tus, "upload-offset": String(received) } });
    }
    return route.fulfill({ status: 200, headers: { ...tus, "upload-offset": String(received) } });
  });

  // Realtime: websocket falso que acepta los joins y empuja cambios de postgres_changes.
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
    b.avatarRequests.push(route.request().postDataJSON() as Row);
    return json(route, { avatar_spec: SPEC });
  });
  await page.route("**/api/demo/process", async (route) => {
    b.processRequests.push(route.request().postDataJSON() as Row);
    b.session = { id: SESSION_ID, player_id: UID, status: "processing", stage: "download", progress: 2, error: null, tracks_path: null };
    return json(route, { session_id: SESSION_ID }, 202);
  });
  // El resumen se renderiza en el servidor y consultaría Supabase de verdad: se sustituye el documento.
  await page.route(/\/s\/[0-9a-f-]{36}(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Resumen simulado</h1>" }));
  return b;
}

/** Pasos del jugador desde el código hasta «Estás en cancha». La foto sale de la galería (input de archivo). */
async function checkIn(page: Page) {
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("photo-preview")).toBeVisible();
  await page.getByRole("button", { name: "Usar esta foto" }).click();
  await expect(page.getByTestId("step-style")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Entrar a la cancha" }).click();
  await expect(page.getByRole("heading", { name: "Estás en cancha" })).toBeVisible({ timeout: 30_000 });
}

for (const vp of [
  { width: 390, height: 844 },
  { width: 1280, height: 720 },
]) {
  test(`qr_to_on_court_under_one_minute ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp);
    const b = await mockBackend(page);
    const t0 = Date.now();

    // QR de la cancha → el enlace que codifica es el check-in
    await page.goto("/court/demo-court/qr");
    await expect(page.getByTestId("qr-code")).toBeVisible();
    const link = (await page.getByTestId("qr-url").innerText()).match(/\/c\/demo-court\S*/)?.[0];
    expect(link).toBeTruthy();

    await page.goto(link!);
    await checkIn(page);

    const elapsed = Date.now() - t0;
    expect(elapsed, `del QR a «Estás en cancha» tardó ${elapsed} ms`).toBeLessThan(60_000);
    expect(b.uploads.some((u) => u.startsWith(`selfies/${UID}/`))).toBe(true);
    expect(b.avatarRequests).toHaveLength(1);
    expect(b.player).toMatchObject({ avatar_spec: SPEC });
  });
}

test("example_demo_reaches_summary", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const b = await mockBackend(page);
  await page.goto("/demo");

  // «Usar ejemplo» salta la foto y el video propios: carga el video de ejemplo
  const example = page.getByRole("button", { name: "Usar ejemplo" });
  await expect(example).toBeVisible();
  await expect(example).toBeEnabled();
  await example.click();
  await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: 30_000 });
  expect(b.uploads.some((u) => u.includes(`videos/${UID}/`))).toBe(true);
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByTestId("calibrate")).toBeVisible();
  await expect(page.locator("[data-testid^='corner-']")).toHaveCount(4);
  await page.getByRole("button", { name: "Analizar" }).click();
  await expect(page.getByTestId("demo-progress")).toBeVisible();
  expect(b.processRequests).toHaveLength(1);
  expect(String((b.processRequests[0] as { video_path: string }).video_path)).toContain(UID);

  // Realtime empuja el avance y al quedar listo navega al resumen
  await expect(async () => {
    b.pushSession({ status: "processing", stage: "track", progress: 30 });
    await expect(page.getByTestId("demo-stage")).toHaveText("Buscándote en la cancha…", { timeout: 800 });
  }).toPass({ timeout: 15_000 });
  await expect(async () => {
    b.pushSession({ status: "ready", stage: "upload", progress: 100 });
    await expect(page).toHaveURL(new RegExp(`/s/${SESSION_ID}$`), { timeout: 800 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Resumen simulado" })).toBeVisible();
});

/** Pantalla de la cancha (tablet): la RPC court_events y las imágenes públicas están simuladas. */
async function openTablet(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  const events: Row[] = [];
  const tablet = { polls: 0, push: (e: Row) => void events.push(e) };
  await page.route(/\/storage\/v1\/object\/public\/avatars\//, (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: PIXEL }));
  await page.route(/\/rest\/v1\/rpc\/court_events/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    tablet.polls += 1;
    const { after_seq } = req.postDataJSON() as { after_seq: number };
    await route.fulfill({
      status: 200,
      headers: CORS,
      contentType: "application/json",
      body: JSON.stringify(events.filter((e) => (e.seq as number) > after_seq)),
    });
  });
  await page.goto("/court/demo-court/qr");
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  // la pantalla ya tomó su línea base: lo anterior a ella no se anuncia
  await expect.poll(() => tablet.polls, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  return { context, page, tablet };
}

test("tablet_shows_avatar_preview_after_reveal", async ({ page, browser }) => {
  const { context, page: court, tablet } = await openTablet(browser);
  try {
    await mockBackend(page);
    await page.goto("/c/demo-court");
    await checkIn(page);

    // al entrar a la cancha, el worker/BD publica el evento avatar_ready con los datos públicos del jugador
    tablet.push({ seq: 1, kind: "avatar_ready", court_id: "demo-court", player_code: CODE, alias: "Sofi", at: new Date().toISOString(), avatar_spec: SPEC, avatar_png_path: `${CODE}/avatar.png` });

    const preview = court.getByTestId("arrival-preview");
    await expect(preview).toBeVisible({ timeout: 10_000 });
    await expect(preview.getByTestId("arrival-code")).toHaveText(CODE);
    await expect(preview.getByTestId("arrival-qr")).toBeInViewport();
    // y después regresa al QR para el siguiente jugador
    await expect(preview).toHaveCount(0, { timeout: 15_000 });
    await expect(court.getByTestId("qr-code")).toBeVisible();
  } finally {
    await context.close();
  }
});
