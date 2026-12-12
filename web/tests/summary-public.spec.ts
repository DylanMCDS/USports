import { test, expect } from "@playwright/test";

const PUBLIC = "/s/fixture?fixture=1&public=1";

test("public_view_hides_private_sections", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PUBLIC);
  await expect(page.getByRole("heading", { level: 1, name: /Noche de cancha rápida/i })).toBeVisible();
  // públicas: números, mapa de calor, highlights (reel) e insignias
  await expect(page.getByTestId("summary-stats")).toBeVisible();
  await expect(page.getByTestId("summary-heatmap")).toBeVisible();
  await expect(page.getByTestId("summary-badges")).toBeVisible();
  // privadas: consejo del coach e intensidad detallada; jamás foto ni video original
  await expect(page.getByTestId("summary-coach-tip")).toHaveCount(0);
  await expect(page.getByTestId("summary-intensity")).toHaveCount(0);
  await expect(page.locator('img[src*="selfie"], video[src*="raw"], video[src*="video_path"]')).toHaveCount(0);
});

test("shows_discover_usports_call_to_action", async ({ page }) => {
  await page.goto(PUBLIC);
  const cta = page.getByRole("link", { name: /Descubre USports y juega/i });
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", "/");
});

test("owner_view_keeps_private_sections", async ({ page }) => {
  await page.goto("/s/fixture?fixture=1");
  await expect(page.getByTestId("summary-coach-tip")).toBeVisible();
  // El mismo testid que la vista pública espera en 0: así esa aserción nunca pasa en vacío.
  await expect(page.getByTestId("summary-intensity")).toBeVisible();
  await expect(page.getByRole("link", { name: /Descubre USports y juega/i })).toHaveCount(0);
});
