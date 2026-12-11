import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

// WebGL por software: el revelado del avatar usa three.
test.use({
  viewport: { width: 1280, height: 900 },
  launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
});

const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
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
  session: Row | null;
  uploads: string[];
  avatarRequests: Row[];
  processRequests: Row[];
  pushSession(patch: Row): void;
};

/** Supabase, /api/avatar, /api/demo/process y el resumen simulados: ninguna petición sale a la red real. */
async function mockBackend(page: Page): Promise<Backend> {
  const b: Backend = { session: null, uploads: [], avatarRequests: [], processRequests: [], pushSession: () => {} };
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
      b.uploads.push(url.pathname.replace("/storage/v1/object/", ""));
      // createSignedUploadUrl responde {url}; la subida firmada (PUT) responde {Key}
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

  // Subida resumible (TUS): crea, recibe tramos y responde el offset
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

async function uploadPhoto(page: Page) {
  await expect(page.getByTestId("photo-input")).toBeEnabled(); // habilitado cuando el jugador ya existe
  await page.getByTestId("photo-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("demo-reveal")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continuar" }).click();
}

async function uploadVideo(page: Page) {
  // Chromium de pruebas no decodifica H.264: el contenido es webm con el nombre y tipo de un mp4.
  await expect(page.getByTestId("video-input")).toBeEnabled();
  await page.getByTestId("video-input").setInputFiles({ name: "partido.mp4", mimeType: "video/mp4", buffer: VIDEO });
  await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continuar" }).click();
}

test("demo_uploads_photo_and_reveals_avatar", async ({ page }) => {
  const b = await mockBackend(page);
  await page.goto("/demo");
  await expect(page.getByTestId("photo-input")).toBeEnabled();
  await page.getByTestId("photo-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("demo-reveal")).toBeVisible({ timeout: 30_000 });
  expect(b.uploads.some((u) => u.includes(`selfies/${UID}/`))).toBe(true);
  expect(b.avatarRequests).toHaveLength(1);
  expect(String(b.avatarRequests[0].selfie_path)).toContain(UID);
  await expect(page.getByTestId("demo-reveal")).toContainText("US-K7M2");
});

test("demo_calibration_has_four_draggable_corners", async ({ page }) => {
  const b = await mockBackend(page);
  await page.goto("/demo");
  await uploadPhoto(page);
  await uploadVideo(page);
  expect(b.uploads.some((u) => u.includes(`videos/${UID}/`))).toBe(true);

  await expect(page.getByTestId("calibrate")).toBeVisible();
  const corners = page.locator("[data-testid^='corner-']");
  await expect(corners).toHaveCount(4);

  const first = page.getByTestId("corner-0");
  const before = await first.boundingBox();
  if (!before) throw new Error("corner-0 sin caja");
  const cx = before.x + before.width / 2;
  const cy = before.y + before.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy - 30, { steps: 6 });
  await page.mouse.up();
  const after = await first.boundingBox();
  if (!after) throw new Error("corner-0 sin caja");
  expect(Math.round(after.x - before.x)).toBeGreaterThanOrEqual(30);
  expect(Math.round(before.y - after.y)).toBeGreaterThanOrEqual(20);

  await page.getByRole("button", { name: "Analizar" }).click();
  await expect(page.getByTestId("demo-progress")).toBeVisible();
  expect(b.processRequests).toHaveLength(1);
  const body = b.processRequests[0] as { corners: { x: number; y: number }[]; video_path: string };
  expect(body.corners).toHaveLength(4);
  expect(body.video_path).toContain(UID);
  for (const c of body.corners) {
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x).toBeLessThanOrEqual(1);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeLessThanOrEqual(1);
  }
  // la esquina arrastrada se movió respecto de la estimación inicial (0.06, 0.86 en la calibración de ejemplo)
  expect(body.corners[0].x).toBeGreaterThan(0.06);
});

test("demo_progress_navigates_to_summary_when_ready", async ({ page }) => {
  const b = await mockBackend(page);
  await page.goto("/demo");
  await uploadPhoto(page);
  await uploadVideo(page);
  await page.getByRole("button", { name: "Analizar" }).click();
  const stage = page.getByTestId("demo-stage");
  await expect(stage).toBeVisible();

  // Realtime empuja el avance: el nombre de la etapa sale en lenguaje humano
  await expect(async () => {
    b.pushSession({ status: "processing", stage: "track", progress: 30 });
    await expect(stage).toHaveText("Buscándote en la cancha…", { timeout: 800 });
  }).toPass({ timeout: 15_000 });
  await expect(async () => {
    b.pushSession({ status: "processing", stage: "metrics", progress: 70 });
    await expect(stage).toHaveText("Midiendo tu velocidad…", { timeout: 800 });
  }).toPass({ timeout: 15_000 });

  await expect(async () => {
    b.pushSession({ status: "ready", stage: "upload", progress: 100 });
    await expect(page).toHaveURL(new RegExp(`/s/${SESSION_ID}$`), { timeout: 800 });
  }).toPass({ timeout: 15_000 });
});
