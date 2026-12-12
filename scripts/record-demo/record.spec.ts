import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * CS-017 · Graba el recorrido real sobre la URL de producción (sin mocks):
 * QR -> check-in -> avatar -> demo con video -> proceso en vivo -> resumen -> compartir -> cancha virtual en la TV.
 * Cada escena es un contexto con su propio video (.webm) en OUT; build.sh los edita con ffmpeg.
 * Env: MATCH_VIDEO (video del partido; por defecto worker/example/video.mp4), E2E_BASE_URL (obligatoria, producción), RECORD_OUT (por defecto /tmp/usports-record), E2E_CHANNEL (chrome).
 */
const BASE = (process.env.E2E_BASE_URL ?? "").replace(/\/$/, "");
const OUT = process.env.RECORD_OUT ?? "/tmp/usports-record";
const COURT = process.env.COURT_ID ?? "demo-court";
const EXAMPLE = path.resolve(__dirname, "../../worker/example");
// Foto de cuerpo entero de una persona que dio su permiso (PLAYER_PHOTO). La de worker/example es una figura
// sintética sin pies y /api/avatar la rechaza con 422 ("No te vemos de cuerpo entero").
// Video del partido a subir (MATCH_VIDEO); por defecto el de worker/example.
const MATCH_VIDEO = process.env.MATCH_VIDEO ?? path.join(EXAMPLE, "video.mp4");
const PLAYER_PHOTO = process.env.PLAYER_PHOTO ?? "";
const DESKTOP = { width: 1920, height: 1080 };
const PHONE = { width: 540, height: 960 };
const marks: Record<string, number> = {};

async function scene(browser: Browser, name: string, size: { width: number; height: number }, body: (page: Page, ctx: BrowserContext) => Promise<void>) {
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: size,
    recordVideo: { dir: path.join(OUT, `raw-${name}`), size },
    permissions: ["camera"],
    reducedMotion: "no-preference",
  });
  const page = await ctx.newPage();
  const t0 = Date.now();
  marks[`${name}:t0`] = 0;
  const mark = (k: string) => (marks[`${name}:${k}`] = (Date.now() - t0) / 1000);
  (page as Page & { mark?: (k: string) => void }).mark = mark;
  try {
    await body(page, ctx);
  } finally {
    const video = page.video();
    await ctx.close();
    if (video) renameSync(await video.path(), path.join(OUT, `${name}.webm`));
    marks[`${name}:duration`] = (Date.now() - t0) / 1000;
  }
}
const markOf = (p: Page, k: string) => (p as Page & { mark?: (k: string) => void }).mark?.(k);
const dwell = (p: Page, ms: number) => p.waitForTimeout(ms);

test("graba el recorrido de produccion", async ({ browser }) => {
  expect(BASE, "E2E_BASE_URL (URL de produccion) es obligatoria").toMatch(/^https:\/\//);
  expect(PLAYER_PHOTO, "PLAYER_PHOTO: ruta a una foto de cuerpo entero con permiso de la persona").not.toBe("");
  mkdirSync(OUT, { recursive: true });

  await scene(browser, "01-qr", DESKTOP, async (page) => {
    await page.goto(`/court/${COURT}/qr`);
    await expect(page.getByTestId("qr-code")).toBeVisible({ timeout: 30_000 });
    await dwell(page, 5000);
  });

  await scene(browser, "02-checkin", PHONE, async (page) => {
    await page.goto(`/c/${COURT}`);
    await expect(page.getByTestId("player-code")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("button", { name: "Tomar foto" })).toBeEnabled({ timeout: 30_000 });
    await dwell(page, 1500);
    // La cámara falsa de Chromium no es una persona: la foto de cuerpo entero entra por el selector de archivo.
    await page.getByTestId("file-input").setInputFiles(PLAYER_PHOTO);
    await expect(page.getByTestId("photo-preview")).toBeVisible({ timeout: 15_000 });
    await dwell(page, 1500);
    await page.getByRole("button", { name: "Usar esta foto" }).click();
    await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 90_000 });
    await dwell(page, 5000); // el avatar 3D ya revelado
    await page.getByRole("button", { name: "Entrar a la cancha" }).click();
    await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
    await dwell(page, 3000);
  });

  let sessionUrl = "";
  await scene(browser, "03-demo", DESKTOP, async (page) => {
    await page.goto("/demo");
    await expect(page.getByTestId("photo-input")).toBeEnabled({ timeout: 30_000 });
    await dwell(page, 1500);
    await page.getByTestId("photo-input").setInputFiles(PLAYER_PHOTO);
    await expect(page.getByTestId("demo-reveal")).toBeVisible({ timeout: 120_000 });
    await dwell(page, 4000);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("video-input")).toBeEnabled();
    await page.getByTestId("video-input").setInputFiles(MATCH_VIDEO);
    await expect(page.getByTestId("upload-done")).toBeVisible({ timeout: 300_000 });
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByTestId("calibrate")).toBeVisible();
    await dwell(page, 3000);
    await page.getByRole("button", { name: "Analizar" }).click();
    await expect(page.getByTestId("demo-progress")).toBeVisible();
    markOf(page, "progress-start");
    await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/, { timeout: 20 * 60_000 });
    markOf(page, "progress-end");
    sessionUrl = page.url();
  });

  await scene(browser, "04-summary", DESKTOP, async (page) => {
    await page.goto(sessionUrl);
    await expect(page.getByTestId("summary-stats")).toBeVisible({ timeout: 60_000 });
    await dwell(page, 4000);
    for (const id of ["summary-heatmap", "summary-reel", "summary-share"]) {
      await page.getByTestId(id).scrollIntoViewIfNeeded();
      await dwell(page, 3500);
    }
    await expect(page.getByRole("button", { name: "Compartir mi resumen" })).toBeEnabled();
    await dwell(page, 1500);
  });

  await scene(browser, "05-tv", DESKTOP, async (page) => {
    await page.goto(`/court/${COURT}/tv`);
    await expect(page.getByTestId("tv")).toHaveAttribute("data-mode", /replay|live/, { timeout: 60_000 });
    await expect(page.getByTestId("court3d")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
    await dwell(page, 12_000);
  });

  writeFileSync(path.join(OUT, "marks.json"), JSON.stringify(marks, null, 2));
});
