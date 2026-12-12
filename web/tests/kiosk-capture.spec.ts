import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// CS-053: la tablet de la cancha toma la foto de cuerpo entero. Cámara falsa de Chromium; la RPC
// `court_events` y la subida de la foto están simuladas: ninguna petición sale a la red real.
test.use({
  viewport: { width: 1280, height: 720 },
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
test.setTimeout(90_000);

const SHOTS = path.resolve(__dirname, "../test-results/CS-053");
const COURT = "demo-court";
const TOKEN = "tablet-token-de-prueba";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };

type Event = Record<string, unknown> & { seq: number };
const photoRequested = (seq: number, code: string, alias: string): Event => ({ seq, kind: "photo_requested", court_id: COURT, player_code: code, alias, at: new Date().toISOString() });
const photoTaken = (seq: number, code: string, alias: string): Event => ({ ...photoRequested(seq, code, alias), kind: "photo_taken" });

type Upload = { auth: string | null; contentType: string; body: Buffer };

async function openTablet(page: Page, opts: { uploadStatus?: number } = {}) {
  const events: Event[] = [];
  const b = { polls: 0, uploads: [] as Upload[], push: (...e: Event[]) => void events.push(...e) };
  await page.route(/\/rest\/v1\/rpc\/court_events/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    b.polls += 1;
    const { after_seq } = req.postDataJSON() as { after_seq: number };
    await route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(events.filter((e) => e.seq > after_seq)) });
  });
  await page.route(`**/api/kiosk/${COURT}/photo`, async (route) => {
    const req = route.request();
    b.uploads.push({ auth: req.headers()["authorization"] ?? null, contentType: req.headers()["content-type"] ?? "", body: req.postDataBuffer() ?? Buffer.alloc(0) });
    const status = opts.uploadStatus ?? 200;
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(status === 200 ? { ok: true } : { error: "turno_vencido" }) });
  });
  await page.goto(`/court/${COURT}/kiosk-capture-lab`);
  await expect(page.getByTestId("kiosk-idle")).toBeVisible();
  // la pantalla ya tomó su línea base: lo anterior a ella no se anuncia
  await expect.poll(() => b.polls, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  return b;
}

test("starts_capture_when_player_turn_arrives", async ({ page }) => {
  const b = await openTablet(page);
  await expect(page.getByTestId("kiosk-session")).toHaveCount(0);
  b.push(photoRequested(1, "US-A423", "Diego"));

  const session = page.getByTestId("kiosk-session");
  await expect(session).toBeVisible({ timeout: 10_000 });
  // la tablet deja el QR
  await expect(page.getByTestId("kiosk-idle")).toHaveCount(0);
  await expect(page.getByTestId("kiosk-title")).toHaveText("DIEGO · US-A423 · PONTE DE CUERPO ENTERO");
  await expect(session.getByTestId("camera-video")).toBeVisible();
  await expect(session.locator("svg").first()).toBeVisible(); // silueta guía
  await expect(session.getByTestId("countdown")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(SHOTS, "tablet-countdown.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(session.getByTestId("countdown")).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "tablet-390.png") });
});

test("uploads_with_tablet_token", async ({ page }) => {
  const b = await openTablet(page);
  b.push(photoRequested(1, "US-K7M2", "Sofi"));

  await expect.poll(() => b.uploads.length, { timeout: 30_000 }).toBe(1);
  const up = b.uploads[0];
  expect(up.auth).toBe(`Bearer ${TOKEN}`);
  expect(up.contentType).toMatch(/^multipart\/form-data/);
  const text = up.body.toString("latin1");
  expect(text).toContain('name="player_code"');
  expect(text).toContain("US-K7M2");
  expect(text).toContain('name="photo"');
  expect(text).toContain("image/jpeg");
});

test("clears_photo_from_screen_after_upload", async ({ page }) => {
  const b = await openTablet(page);
  b.push(photoRequested(1, "US-K7M2", "Sofi"));

  // muestra la foto con «¿Repetir?» unos 2 s
  const preview = page.getByTestId("kiosk-photo-preview");
  await expect(preview).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "¿Repetir?" })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "tablet-preview.png") });
  const shownAt = Date.now();

  // luego la borra de la pantalla y la sube
  await expect(preview).toHaveCount(0, { timeout: 10_000 });
  expect(Date.now() - shownAt).toBeGreaterThanOrEqual(1500);
  await expect.poll(() => b.uploads.length, { timeout: 10_000 }).toBe(1);

  // sin foto en el DOM ni almacenada en el dispositivo; regresa al QR
  await expect(page.getByTestId("kiosk-idle")).toBeVisible({ timeout: 10_000 });
  expect(await page.locator("img[src^='blob:'], img[src^='data:']").count()).toBe(0);
  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    caches: (await caches.keys()).length,
    dbs: (await indexedDB.databases()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, caches: 0, dbs: 0 });
});

test("follows_with_next_player_in_queue", async ({ page }) => {
  const b = await openTablet(page);
  b.push(photoRequested(1, "US-K7M2", "Sofi"), photoRequested(2, "US-P3QA", "Leo"));

  await expect(page.getByTestId("kiosk-title")).toHaveText("SOFI · US-K7M2 · PONTE DE CUERPO ENTERO", { timeout: 10_000 });
  await expect(page.getByTestId("kiosk-title")).toHaveText("LEO · US-P3QA · PONTE DE CUERPO ENTERO", { timeout: 30_000 });
  await expect.poll(() => b.uploads.length, { timeout: 30_000 }).toBe(2);
});

test("ends_session_when_turn_is_taken_elsewhere", async ({ page }) => {
  const b = await openTablet(page);
  b.push(photoRequested(1, "US-K7M2", "Sofi"));
  await expect(page.getByTestId("kiosk-session")).toBeVisible({ timeout: 10_000 });
  b.push(photoTaken(2, "US-K7M2", "Sofi"));
  await expect(page.getByTestId("kiosk-idle")).toBeVisible({ timeout: 10_000 });
  expect(b.uploads).toHaveLength(0);
});

test.describe("sin permiso de cámara", () => {
  test("camera_denied_tells_player_to_use_phone", async ({ page }) => {
    // Playwright no permite cambiar launchOptions dentro de un describe: se niega el permiso en la página.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
    const b = await openTablet(page);
    b.push(photoRequested(1, "US-K7M2", "Sofi"));

    const denied = page.getByTestId("camera-denied");
    await expect(denied).toBeVisible({ timeout: 10_000 });
    await expect(denied).toContainText("tablet");
    await expect(denied).toContainText("celular");
    await page.screenshot({ path: path.join(SHOTS, "tablet-denied.png") });
    expect(b.uploads).toHaveLength(0);
    // después regresa al QR para el siguiente
    await expect(page.getByTestId("kiosk-idle")).toBeVisible({ timeout: 20_000 });
  });
});
