import { test, expect, type Page } from "@playwright/test";

// CS-052: módulo tablet de la cancha. Todo simulado: ninguna petición sale a la red real.
test.use({ viewport: { width: 1280, height: 800 } });
test.setTimeout(60_000);

const TOKEN_KEY = "usports.tablet.token";
const RPC = /\/rest\/v1\/rpc\/court_events/;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };

async function setup(page: Page, opts: { heartbeatFailures?: number } = {}) {
  const state = { heartbeats: 0, wake: 0 };
  await page.addInitScript(
    ([key]) => {
      localStorage.setItem(key, "tok-de-prueba");
      const w = window as unknown as { __wake: number };
      w.__wake = 0;
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          request: async () => {
            w.__wake += 1;
            return { release: async () => {}, addEventListener: () => {}, released: false };
          },
        },
      });
    },
    [TOKEN_KEY],
  );
  await page.route(RPC, (route) =>
    route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 204, headers: CORS })
      : route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: "[]" }),
  );
  await page.route("**/api/kiosk/demo-court/heartbeat", async (route) => {
    state.heartbeats += 1;
    if (state.heartbeats <= (opts.heartbeatFailures ?? 0)) return route.abort("connectionfailed");
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
  });
  return state;
}

test("qr_points_to_join_url_of_court", async ({ page }) => {
  await setup(page);
  await page.goto("/court/demo-court/tablet");
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  await expect(page.getByTestId("qr-url")).toHaveText(/\/c\/demo-court$/);
  expect(await page.locator('link[rel="manifest"]').getAttribute("href")).toBe("/tablet.webmanifest");
  const manifest = await (await page.request.get("/tablet.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toContain("/tablet");
});

test("keeps_screen_awake_and_reconnects", async ({ page }) => {
  const state = await setup(page, { heartbeatFailures: 1 });
  await page.goto("/court/demo-court/tablet");
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wake: number }).__wake)).toBeGreaterThanOrEqual(1);
  // el primer latido falla: avisa y se reconecta sola
  await expect(page.getByTestId("tablet-offline")).toBeVisible();
  await expect(page.getByTestId("tablet-offline")).toBeHidden({ timeout: 15_000 });
  expect(state.heartbeats).toBeGreaterThanOrEqual(2);
  // al volver a la pestaña, el Wake Lock se pide de nuevo
  const before = await page.evaluate(() => (window as unknown as { __wake: number }).__wake);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wake: number }).__wake)).toBeGreaterThan(before);
});

test("no_animation_with_reduced_motion", async ({ page }) => {
  await setup(page);
  const animated = () =>
    page.evaluate(() => [...document.querySelectorAll("main *")].filter((el) => getComputedStyle(el).animationName !== "none").length);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/court/demo-court/tablet");
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  expect(await animated()).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  expect(await animated()).toBe(0);
});
