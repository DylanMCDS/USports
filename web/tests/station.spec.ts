import { test, expect, type Page } from "@playwright/test";
import { createUploadTarget, type StationDb } from "../src/app/court/[courtId]/camera/station-upload";

// Cámara falsa de Chromium: getUserMedia y MediaRecorder reales, sin hardware.
test.use({
  viewport: { width: 844, height: 390 },
  permissions: ["camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

type Station = { recorded: number; recording: boolean; phase: string; queued: number; uploaded: number };
const station = (page: Page) => page.evaluate(() => (window as unknown as { __station: Station }).__station);

/** Supabase simulado: la ruta firma y el "bucket" solo anota lo que recibe. */
async function mockStorage(page: Page, opts: { courtExists?: boolean } = {}) {
  // El último tramo se publica en el evento stop, después del clic. Observamos
  // cada grabador real sin sustituir su stream, sus eventos ni sus tiempos.
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start;
    let pending = 0;
    MediaRecorder.prototype.start = function (...args) {
      start.apply(this, args);
      document.documentElement.dataset.recorders = String(++pending);
      this.addEventListener("stop", () => {
        document.documentElement.dataset.recorders = String(--pending);
      }, { once: true });
    };
  });
  const net = { offline: false, signed: [] as number[], put: [] as { path: string; bytes: number; upsert: string | undefined }[] };
  await page.route("**/court/*/camera/upload", async (route) => {
    if (net.offline) return route.abort("failed");
    if (opts.courtExists === false) return route.fulfill({ status: 404, json: { error: "cancha_desconocida" } });
    const body = route.request().postDataJSON() as { t0_ms: number; ext: string };
    net.signed.push(body.t0_ms);
    const path = `courts/demo-court/station/${body.t0_ms}.${body.ext}`;
    const origin = new URL(route.request().url()).origin;
    return route.fulfill({ json: { path, signed_url: `${origin}/__storage/${path}?token=t`, token: "t" } });
  });
  await page.route("**/__storage/**", async (route) => {
    if (net.offline) return route.abort("failed");
    const req = route.request();
    net.put.push({
      path: new URL(req.url()).pathname.replace("/__storage/", ""),
      bytes: req.postDataBuffer()?.length ?? 0,
      upsert: req.headers()["x-upsert"],
    });
    return route.fulfill({ json: { Key: "ok" } });
  });
  return net;
}

const t0Of = (path: string) => Number(/(\d+)\.webm$/.exec(path)?.[1]);

test("stores_uploaded_segments_in_order", async ({ page }) => {
  const net = await mockStorage(page);
  await page.goto("/court/demo-court/camera?segment_ms=600");
  await expect(page.getByTestId("court-polygon")).toBeVisible();
  await expect(page.getByTestId("station-privacy")).toContainText("El video no se guarda");
  await page.getByTestId("station-start").click();

  await expect.poll(() => net.put.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId("station-status")).toHaveAttribute("data-phase", /uploading|idle/);
  await expect(page.getByTestId("station-latency")).toContainText(/Latencia \d+\.\d s/);
  await page.getByTestId("station-stop").click();
  await expect(page.locator("html")).toHaveAttribute("data-recorders", "0");
  await expect.poll(async () => (await station(page)).queued).toBe(0);
  await expect.poll(async () => (await station(page)).uploaded).toBe((await station(page)).recorded);

  const t0s = net.put.map((p) => t0Of(p.path));
  expect(t0s.length).toBeGreaterThanOrEqual(3);
  expect(t0s).toEqual([...t0s].sort((a, b) => a - b)); // en el orden en que se grabaron
  expect(new Set(t0s).size).toBe(t0s.length); // sin repetir
  expect(net.signed).toEqual(t0s);
  for (const p of net.put) {
    expect(p.path).toMatch(/^courts\/demo-court\/station\/\d{13}\.webm$/);
    expect(p.bytes).toBeGreaterThan(1000); // un video de verdad, no un cuerpo vacío
    expect(p.upsert).toBe("true");
  }
});

test("rejects_segment_for_unknown_court", async ({ page }) => {
  // el servidor: sin cancha no hay URL firmada
  const signed: string[] = [];
  const db: StationDb = {
    courtExists: async (id) => id === "demo-court",
    signedUpload: async (path) => (signed.push(path), { signedUrl: `https://storage.test/${path}`, token: "t" }),
  };
  const now = Date.now();
  const unknown = await createUploadTarget("no-existe", { t0_ms: now, ext: "webm" }, db, { now: () => now });
  expect(unknown).toEqual({ status: 404, body: { error: "cancha_desconocida" } });
  expect(signed).toEqual([]);
  const known = await createUploadTarget("demo-court", { t0_ms: now, ext: "webm" }, db, { now: () => now });
  expect(known.status).toBe(200);
  expect(signed).toEqual([`courts/demo-court/station/${now}.webm`]);
  const bad = [
    { t0_ms: now, ext: "../x" },
    { t0_ms: "1", ext: "webm" },
    { t0_ms: now + 7_200_000, ext: "webm" },
    null,
  ];
  for (const body of bad) expect((await createUploadTarget("demo-court", body, db, { now: () => now })).status).toBe(400);
  expect((await createUploadTarget("../etc", { t0_ms: now, ext: "webm" }, db, { now: () => now })).status).toBe(400);

  // el navegador: al recibir el rechazo deja de grabar y no sube nada
  const net = await mockStorage(page, { courtExists: false });
  await page.goto("/court/no-existe/camera?segment_ms=600");
  await page.getByTestId("station-start").click();
  await expect(page.getByTestId("station-status")).toContainText("Esta cancha no existe");
  await expect(page.getByTestId("station-start")).toBeDisabled();
  await page.waitForTimeout(1500);
  expect(net.put).toEqual([]);
  expect((await station(page)).recording).toBe(false);
});

test("station_resumes_upload_after_network_error", async ({ page }) => {
  const net = await mockStorage(page);
  await page.goto("/court/demo-court/camera?segment_ms=600");
  await page.getByTestId("station-start").click();
  await expect.poll(() => net.put.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

  net.offline = true; // se cae la red
  const before = net.put.length;
  await expect(page.getByTestId("station-status")).toContainText("Sin red", { timeout: 15_000 });
  await expect.poll(async () => (await station(page)).queued, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(net.put.length).toBe(before); // nada se sube mientras no hay red

  net.offline = false; // vuelve
  await expect(page.getByTestId("station-status")).not.toContainText("Sin red", { timeout: 20_000 });
  await page.getByTestId("station-stop").click();
  await expect(page.locator("html")).toHaveAttribute("data-recorders", "0");
  await expect.poll(async () => (await station(page)).queued).toBe(0);
  await expect.poll(async () => (await station(page)).uploaded, { timeout: 30_000 }).toBe((await station(page)).recorded);

  const t0s = net.put.map((p) => t0Of(p.path));
  expect(t0s.length).toBe((await station(page)).recorded); // ninguno se perdió
  expect(t0s).toEqual([...t0s].sort((a, b) => a - b)); // y siguen en orden
  expect(new Set(t0s).size).toBe(t0s.length); // sin duplicados
});
