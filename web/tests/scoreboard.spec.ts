import { test, expect, type Page } from "@playwright/test";

async function tv(page: Page, query: string) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/kit/scoreboard?${query}`);
}

test("scoreboard_renders_fixture_at_1080p", async ({ page }) => {
  // t=8.5 del fixture: US-7F3K lleva 2.5 s a 27.4 km/h y Mateo (K7QM4P) tiene el balón.
  await tv(page, "t=8.5&paused=1");
  const panel = page.getByTestId("scoreboard");
  await expect(panel).toBeVisible();

  const hero = page.getByTestId("scoreboard-hero");
  await expect(hero).toContainText("Líder de velocidad");
  await expect(hero).toContainText("US-7F3K");
  const speed = page.getByTestId("hero-speed");
  await expect(speed).toHaveText("27.4");
  const heroPx = await speed.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(heroPx).toBeGreaterThanOrEqual(67);
  expect(heroPx).toBeLessThanOrEqual(96);

  const rows = page.getByTestId("scoreboard-row");
  const n = await rows.count();
  expect(n).toBeGreaterThanOrEqual(3);
  expect(n).toBeLessThanOrEqual(5);
  const holder = rows.filter({ hasText: "K7QM4P" });
  await expect(holder.getByRole("img", { name: "Tiene el balón" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Tiene el balón" })).toHaveCount(1);

  await expect(page.getByTestId("scoreboard-ticker")).toContainText(/US-7F3K a 27\.4 km\/h/);
  await expect(panel.getByText(/estimado por visión/i)).toBeVisible();
  await expect(panel).toContainText("Repetición");

  // Panel lateral de 400 px que cabe en 1080 sin scroll ni texto menor a 21 px; 1 decimal como máximo.
  const box = await panel.boundingBox();
  expect(Math.round(box!.width)).toBe(400);
  expect(box!.height).toBeLessThanOrEqual(1080);
  const fit = await panel.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  expect(fit).toBe(true);
  const smallest = await panel.evaluate((root) => {
    let min = Infinity;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (!node.textContent?.trim() || !node.parentElement) continue;
      const cs = getComputedStyle(node.parentElement);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      min = Math.min(min, parseFloat(cs.fontSize));
    }
    return min;
  });
  expect(smallest).toBeGreaterThanOrEqual(21);
  expect(await panel.innerText()).not.toMatch(/\d\.\d\d/);
  await page.screenshot({ path: "test-results/scoreboard-1080p.png" });
});

test("ticker_event_lasts_4_seconds", async ({ page }) => {
  await tv(page, "t=19.5&paused=1"); // el último evento (salto) fue a los 15 s: ya pasó
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  await expect(page.getByTestId("scoreboard-ticker")).toHaveCount(0);
});

test("empty_state_shows_qr_prompt", async ({ page }) => {
  await tv(page, "state=empty");
  const empty = page.getByTestId("scoreboard-empty");
  await expect(empty).toBeVisible();
  await expect(empty).toContainText("Escanea y entra a la cancha");
  const qr = empty.getByRole("img", { name: /código qr/i });
  await expect(qr).toBeVisible();
  expect(await qr.locator("path").count()).toBeGreaterThan(0);
  await expect(page.getByTestId("scoreboard-hero")).toHaveCount(0);
  await page.screenshot({ path: "test-results/scoreboard-empty.png" });
});

test("loading_and_lost_states", async ({ page }) => {
  await tv(page, "state=loading");
  await expect(page.getByTestId("scoreboard")).toContainText("Cargando la cancha");
  await tv(page, "state=lost&t=8.5");
  await expect(page.getByTestId("scoreboard").getByRole("alert")).toContainText("Conexión perdida");
  await expect(page.getByTestId("hero-speed")).toHaveText("27.4");
});
