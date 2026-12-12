import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// CS-029: el avatar aparece en la pantalla de la cancha al hacer check-in. La RPC `court_events` y el
// storage están simulados; ninguna petición sale a la red real.
test.use({ viewport: { width: 1280, height: 720 }, launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } });
test.setTimeout(90_000);

const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpVHgAAAABJRU5ErkJggg==", "base64");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };

type Event = Record<string, unknown> & { seq: number };

function avatarReady(seq: number, code: string, alias: string): Event {
  return { seq, kind: "avatar_ready", court_id: "demo-court", player_code: code, alias, at: new Date().toISOString(), avatar_spec: SPEC, avatar_png_path: `${code}/avatar.png` };
}

async function openCourt(page: Page, opts: { backlog?: Event[]; fail?: boolean } = {}) {
  const events: Event[] = [...(opts.backlog ?? [])];
  const backend = { polls: 0, push: (...e: Event[]) => void events.push(...e) };
  await page.route(/\/storage\/v1\/object\/public\/avatars\//, (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: PNG }));
  await page.route(/\/rest\/v1\/rpc\/court_events/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    backend.polls += 1;
    if (opts.fail) return route.fulfill({ status: 500, headers: CORS, contentType: "application/json", body: '{"message":"sin red"}' });
    const { after_seq } = req.postDataJSON() as { after_seq: number };
    await route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(events.filter((e) => e.seq > after_seq)) });
  });
  await page.goto("/court/demo-court/qr");
  await expect(page.getByTestId("qr-code").first()).toBeVisible();
  return backend;
}

/** Espera a que la pantalla ya haya tomado su línea base (lo anterior a ella no se anuncia). */
async function listening(backend: { polls: number }) {
  await expect.poll(() => backend.polls, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
}

const preview = (page: Page) => page.getByTestId("arrival-preview");

test("shows_avatar_preview_on_avatar_ready", async ({ page }) => {
  const backend = await openCourt(page);
  await listening(backend);
  await expect(preview(page)).toHaveCount(0);
  backend.push(avatarReady(1, "US-K7M2", "Sofi"));

  await expect(preview(page)).toBeVisible({ timeout: 10_000 });
  await expect(preview(page).getByTestId("arrival-code")).toHaveText("US-K7M2");
  await expect(preview(page).getByTestId("arrival-alias")).toHaveText("Sofi");
  await expect(preview(page).locator("[data-reveal-done]")).toBeVisible();
  // el QR sigue a la vista para el siguiente
  await expect(preview(page).getByTestId("arrival-qr")).toBeInViewport();
});

test("queues_several_players", async ({ page }) => {
  const backend = await openCourt(page);
  await listening(backend);
  backend.push(avatarReady(1, "US-K7M2", "Sofi"), avatarReady(2, "US-K7M2", "Sofi"), avatarReady(3, "US-P3QA", "Leo"));

  const code = page.getByTestId("arrival-code");
  await expect(code).toHaveText("US-K7M2", { timeout: 10_000 });
  await expect(code).toHaveText("US-P3QA", { timeout: 10_000 });
  // quien ya apareció no vuelve a salir
  backend.push(avatarReady(4, "US-K7M2", "Sofi"));
  await expect(preview(page)).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(3_000);
  await expect(preview(page)).toHaveCount(0);
});

test("returns_to_qr_after_preview", async ({ page }) => {
  const backend = await openCourt(page);
  await listening(backend);
  backend.push(avatarReady(1, "US-K7M2", "Sofi"));

  await expect(preview(page)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(4_000);
  await expect(preview(page)).toBeVisible();
  await expect(preview(page)).toHaveCount(0, { timeout: 5_000 });
  await expect(page.getByTestId("qr-code")).toBeVisible();
});

test("reduced_motion_shows_final_image", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const backend = await openCourt(page);
  await listening(backend);
  backend.push(avatarReady(1, "US-K7M2", "Sofi"));

  const image = preview(page).getByTestId("arrival-image");
  await expect(image).toBeVisible({ timeout: 10_000 });
  await expect(image).toHaveAttribute("src", /\/storage\/v1\/object\/public\/avatars\/US-K7M2\/avatar\.png$/);
  await expect(preview(page).locator("canvas")).toHaveCount(0);
});

test("does_not_replay_arrivals_from_before_the_screen_opened", async ({ page }) => {
  const backend = await openCourt(page, { backlog: [avatarReady(1, "US-K7M2", "Sofi")] });
  await listening(backend);
  await page.waitForTimeout(3_000);
  await expect(preview(page)).toHaveCount(0);
  backend.push(avatarReady(2, "US-P3QA", "Leo"));
  await expect(page.getByTestId("arrival-code")).toHaveText("US-P3QA", { timeout: 10_000 });
});

test("network_error_keeps_qr_with_notice", async ({ page }) => {
  await openCourt(page, { fail: true });
  await expect(page.getByTestId("arrivals-offline")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("qr-code")).toBeVisible();
});
