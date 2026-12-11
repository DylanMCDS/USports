import { test, expect } from "@playwright/test";

const COMPONENTS = [
  "button",
  "stat-tile",
  "sheet",
  "progress-ring",
  "step-header",
  "toast",
  "badge",
  "skeleton",
  "app-shell",
  "court-svg",
];

test("kit_page_renders_every_component", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kit");
  for (const id of COMPONENTS) {
    await expect(page.getByTestId(`kit-${id}`)).toBeVisible();
  }
  // Button states
  await expect(page.getByRole("button", { name: "Probar demo" }).first()).toBeVisible();
  await expect(page.getByTestId("kit-button-loading")).toHaveAttribute("aria-busy", "true");
  await expect(page.getByTestId("kit-button-disabled")).toBeDisabled();
  // Court has FIBA zones
  await expect(page.getByTestId("court-paint").first()).toBeAttached();
  await expect(page.getByTestId("court-three-point").first()).toBeAttached();
  // Sheet opens and closes
  await page.getByRole("button", { name: "Abrir hoja" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  // Toast
  await page.getByRole("button", { name: "Mostrar aviso" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Listo" })).toBeVisible();
  // Touch targets >= 44px
  const box = await page.getByRole("button", { name: "Probar demo" }).first().boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  // Landing
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Probar demo" })).toHaveAttribute("href", "/demo");
});

test("reduced_motion_disables_animations", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("/kit");
  // Count-up must show its final value, also after hydration has run
  const tile = page.getByTestId("kit-stat-km");
  await tile.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  const value = tile.getByTestId("stat-value");
  await expect(value).toHaveText("2.4");
  await expect(page.getByTestId("kit-stat-km").getByTestId("stat-value")).not.toHaveText("0.0");
  // No running CSS animations on the page
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => a.playState === "running" && a.effect && (a.effect as KeyframeEffect).getTiming().iterations === Infinity).length,
  );
  expect(running).toBe(0);
  const dur = await page.evaluate(
    () => getComputedStyle(document.querySelector('[data-testid="kit-skeleton"] [data-skeleton]')!).animationName,
  );
  expect(dur).toBe("none");
  await ctx.close();
});
