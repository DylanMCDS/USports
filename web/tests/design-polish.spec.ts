import { expect, test } from "@playwright/test";
import scene from "../src/components/court3d/fixtures/court_scene_small.json";

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
  launchOptions: { args: ["--enable-unsafe-swiftshader"] } });

test("every_screen_keeps_its_route_and_copy", async ({ page }) => {
  test.setTimeout(90000);
  await page.route(/\/(auth|rest)\/v1\//, r => r.fulfill({ status: 503, json: {} }));
  await page.route("**/api/court/demo-court/scene", r => r.fulfill({
    json: { session_id: "s1", url: new URL("/sample.json", r.request().url()).href, expires_in: 300 },
  }));
  await page.route("**/sample.json", r => r.fulfill({ json: { ...scene, mode: "replay" } }));
  for (const [url, copy] of [
    ["/", "Juegas como siempre"], ["/c/demo-court", "Check-in"], ["/demo", "Sube tu foto"],
    ["/court/demo-court/live?fixture=1", "Cancha en vivo"], ["/s/fixture?fixture=1", "Compartir mi resumen"],
    ["/court/demo-court/tablet", "Empareja esta tablet"], ["/court/demo-court/qr", "Escanea y entra"],
    ["/court/demo-court/tv", "Repetición"],
  ]) {
    expect((await page.goto(url))?.ok(), url).toBe(true);
    await expect(page.getByText(copy).first()).toBeVisible({ timeout: 15000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), url).toBeLessThanOrEqual(390);
  }
  const qr = await page.getByTestId("tv-qr").boundingBox();
  const button = await page.getByTestId("tv-fullscreen").boundingBox();
  expect(qr && button && (qr.x + qr.width <= button.x || qr.y + qr.height <= button.y ||
    button.y + button.height <= qr.y)).toBe(true);

  // Aunque avance el reloj, la cancha y el marcador deben mostrar el primer fotograma.
  const court = page.getByTestId("court3d");
  await expect(court).toHaveAttribute("data-ready", "true", { timeout: 30000 });
  await expect.poll(async () => Number(await court.getAttribute("data-t"))).toBeGreaterThan(0.7);
  await expect(page.getByTestId("court3d-label").filter({ hasText: "K7QM4P" })).toContainText("13.6");
  await expect(page.getByTestId("hero-speed")).toHaveText("13.6");
});

test("scoreboard_keeps_ranking_visible_on_short_screens", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/kit/scoreboard?t=8.5&paused=1");
  await expect(page.getByTestId("hero-speed")).toHaveText("27.4");
  const list = page.getByRole("list", { name: "Ranking por velocidad máxima" });
  expect(await list.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test("focus_is_visible_on_interactive_elements", async ({ page }) => {
  await page.goto("/court/demo-court/tablet");
  await expect(page.getByRole("textbox")).toBeVisible();
  await page.keyboard.press("Tab");
  const code = page.getByRole("textbox");
  await expect(code).toBeFocused();
  await expect(code).toHaveCSS("outline-style", "solid");
  expect(await code.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2);
});

test("motion_respects_reduced_motion", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("hero-stage")).toBeVisible();
  expect(await page.locator("main").evaluate(el =>
    el.getAnimations({ subtree: true }).filter(a => a.playState === "running").length)).toBe(0);
});
