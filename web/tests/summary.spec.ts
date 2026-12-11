import { test, expect } from "@playwright/test";

test("summary_renders_stats_from_fixture", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/s/fixture?fixture=1");
  await expect(page.getByRole("heading", { level: 1, name: /Noche de cancha rápida/i })).toBeVisible();
  const tiles = page.getByTestId("summary-stats");
  await tiles.scrollIntoViewIfNeeded(); // numbers count up when they enter the viewport
  await expect(tiles).toBeVisible();
  await expect(tiles).toContainText("2.2");
  await expect(tiles).toContainText("21.4");
  await expect(tiles).toContainText("23");
  await expect(tiles).toContainText("14");
  await expect(page.getByTestId("summary-heatmap")).toBeVisible();
  await expect(page.getByTestId("summary-intensity")).toBeVisible();
  await expect(page.getByTestId("summary-badges")).toContainText("Motor incansable");
  await expect(page.getByTestId("summary-coach-tip")).toContainText("Tus saltos bajan");
  await expect(page.getByText(/estimadas por visión/i)).toBeVisible();
});

test("share_story_png_is_1080x1920", async ({ request }) => {
  const story = await request.get("/api/share/fixture?format=story&fixture=1");
  expect(story.status()).toBe(200);
  expect(story.headers()["content-type"]).toContain("image/png");
  const b = await story.body();
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  expect(b.readUInt32BE(16)).toBe(1080);
  expect(b.readUInt32BE(20)).toBe(1920);
  const sq = await request.get("/api/share/fixture?format=square&fixture=1");
  const s = await sq.body();
  expect(s.readUInt32BE(16)).toBe(1080);
  expect(s.readUInt32BE(20)).toBe(1080);
});

test("summary_shows_error_state_for_unknown_session", async ({ page }) => {
  await page.goto("/s/no-existe-123");
  await expect(page.getByTestId("summary-error")).toBeVisible();
  await expect(page.getByText(/no encontramos/i)).toBeVisible();
});
