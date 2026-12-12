import { test, expect } from "@playwright/test";

const stat = (page: import("@playwright/test").Page, id: string) => page.getByTestId(`stat-${id}`);

test("numbers_count_up_to_real_values", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/s/fixture?fixture=1");
  const tiles = page.getByTestId("summary-stats");
  await tiles.scrollIntoViewIfNeeded();
  // terminan en los valores reales de la sesión
  await expect(stat(page, "distance").getByTestId("stat-value")).toHaveText("2.2");
  await expect(stat(page, "top-speed").getByTestId("stat-value")).toHaveText("21.4");
  await expect(stat(page, "jumps").getByTestId("stat-value")).toHaveText("23");
  await expect(stat(page, "sprints").getByTestId("stat-value")).toHaveText("14");
  await expect(stat(page, "on-court").getByTestId("stat-value")).toHaveText("19");
  // cada número explica su fuente
  await stat(page, "distance").hover();
  await expect(page.getByRole("tooltip")).toContainText("posición proyectada en la cancha, 10 fps");
});

test("numbers_are_static_with_reduced_motion", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("http://localhost:" + (process.env.PW_PORT ?? 3000) + "/s/fixture?fixture=1");
  await expect(stat(page, "top-speed").getByTestId("stat-value")).toHaveText("21.4");
  await ctx.close();
});

test("null_metric_shows_not_measured", async ({ page }) => {
  await page.goto("/s/fixture?fixture=unmeasured");
  await expect(stat(page, "top-speed").getByTestId("stat-value")).toHaveText("—");
  await expect(stat(page, "top-speed")).toContainText("no medido");
  await expect(stat(page, "jumps").getByTestId("stat-value")).toHaveText("—");
  await expect(stat(page, "jumps")).toContainText("no medido");
  // lo que sí se midió sigue siendo número (cuenta hacia arriba al entrar en pantalla)
  await stat(page, "sprints").scrollIntoViewIfNeeded();
  await expect(stat(page, "sprints").getByTestId("stat-value")).toHaveText("14");
});

test("shows_recognition_reason", async ({ page }) => {
  await page.goto("/s/fixture?fixture=1");
  const reason = page.getByTestId("match-reason");
  await expect(reason).toBeVisible();
  await expect(reason).toContainText("Te encontramos por");
  const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
  const r = await reason.boundingBox();
  expect(r!.y).toBeGreaterThan(h1!.y); // debajo del título
});

test("unconfirmed_player_shows_empty_state_without_numbers", async ({ page }) => {
  await page.goto("/s/fixture?fixture=unconfirmed");
  const empty = page.getByTestId("summary-unconfirmed");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("No pudimos confirmar que eras tú");
  await expect(page.getByRole("link", { name: /volver a jugar/i })).toHaveAttribute("href", "/");
  await expect(page.getByTestId("summary-stats")).toHaveCount(0);
  await expect(page.getByTestId("summary-heatmap")).toHaveCount(0);
  await expect(page.getByTestId("summary-badges")).toHaveCount(0);
  await expect(page.getByTestId("match-reason")).toHaveCount(0);
});

test("public_summary_never_exposes_photo_or_original_video", async ({ page, request }) => {
  const res = await request.get("/s/fixture?fixture=1&public=1");
  const html = await res.text();
  for (const banned of ["selfie_path", "video_path", "tracks_path", "/object/sign/", "token="]) {
    expect(html, banned).not.toContain(banned);
  }
  await page.goto("/s/fixture?fixture=1&public=1");
  await expect(page.getByTestId("summary-stats")).toBeVisible();
  await expect(page.locator('img[src*="selfie"], video[src*="raw"], video[src*="video_path"], [src*="/sign/"]')).toHaveCount(0);
});

test("summary_mounts_badges_with_tip_and_secondary_metrics", async ({ page }) => {
  await page.goto("/s/fixture?fixture=1");
  const badges = page.getByTestId("summary-badges");
  await expect(badges.getByRole("heading", { name: "Lo que ganaste" })).toBeVisible();
  await expect(badges.getByRole("listitem")).toHaveCount(3);
  // los relatos del recap siguen ahí
  await expect(page.getByTestId("summary-bullets").getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("summary-coach-tip")).toContainText("Consejo del coach");
  const secondary = page.getByTestId("summary-secondary");
  await expect(secondary).toContainText("Velocidad media");
  await expect(secondary).toContainText("km/h");
  await expect(secondary).toContainText("Tiros");
});

test("public_summary_shows_secondary_metrics_without_coach_tip", async ({ page }) => {
  await page.goto("/s/fixture?fixture=1&public=1");
  await expect(page.getByTestId("summary-secondary")).toBeVisible();
  await expect(page.getByTestId("summary-coach-tip")).toHaveCount(0);
});
