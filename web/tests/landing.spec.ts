import { test, expect } from "@playwright/test";

// WebGL por software en chromium headless (igual que court3d.spec).
test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
});

const NOISE =
  /Download the React DevTools|\[HMR\]|Fast Refresh|THREE\.Clock: This module has been deprecated|GL Driver Message|GPU stall due to ReadPixels/;

test("landing_shows_three_wows_and_three_steps", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByTestId("landing-idea")).toContainText("Juegas como siempre");

  for (const id of ["wow-reveal", "wow-court", "wow-summary"]) {
    const wow = page.getByTestId(id);
    await wow.scrollIntoViewIfNeeded();
    await expect(wow).toBeVisible();
  }
  // Los wows son pantallas reales del producto, no mockups.
  await expect(page.getByTestId("wow-summary").getByTestId("stat-tile").first()).toBeVisible();
  await expect(page.getByTestId("wow-court").getByTestId("court3d")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  await expect(page.getByTestId("wow-reveal").locator("canvas")).toBeVisible({ timeout: 90_000 });

  const steps = page.getByTestId("landing-steps").getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText("Escanea");
  await expect(steps.nth(1)).toContainText("Juega");
  await expect(steps.nth(2)).toContainText("Comparte");
});

test("landing_ctas_point_to_demo", async ({ page }) => {
  await page.goto("/");
  const demo = page.getByRole("link", { name: "Probar la demo" }).first();
  await expect(demo).toHaveAttribute("href", "/demo");
  const example = page.getByRole("link", { name: "Usar ejemplo" }).first();
  const href = await example.getAttribute("href");
  expect(href).toMatch(/^\/s\/[\w-]+\?fixture=1$/);
  await example.click();
  await expect(page).toHaveURL(/\/s\/.+fixture=1/);
  await expect(page.getByTestId("summary-stats")).toBeVisible();
});

test("landing_loads_without_console_errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  for (const id of ["wow-reveal", "wow-court", "wow-summary"]) await page.getByTestId(id).scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  expect(problems.filter((p) => !NOISE.test(p))).toEqual([]);
});
