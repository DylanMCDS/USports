import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// WebGL por software en chromium headless (igual que avatar.spec).
test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
  viewport: { width: 1920, height: 1080 },
});

type Frame = { t: number; players: { track_id: number; speed_kmh: number }[] };
type Fixture = { players: { track_id: number; player_code: string | null }[]; frames: Frame[] };
const fixture: Fixture = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../src/components/court3d/fixtures/court_scene_small.json"), "utf8"),
);

// Ruido de terceros/driver, no del código (mismo filtro que avatar.spec).
const NOISE =
  /Download the React DevTools|\[HMR\]|Fast Refresh|THREE\.Clock: This module has been deprecated|GL Driver Message|GPU stall due to ReadPixels/;

async function openLab(page: Page, query: string) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(`/court-lab?${query}`);
  const court = page.getByTestId("court3d");
  await expect(court).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  return { court, problems: () => problems.filter((p) => !NOISE.test(p)) };
}

test("court_lab_renders_all_players_from_fixture", async ({ page }) => {
  const { problems } = await openLab(page, "t=2&playing=0");
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(800);
  expect(box!.height).toBeGreaterThan(400);
  await expect(page.getByTestId("court3d-label")).toHaveCount(fixture.players.length);
  const tracks = await page.getByTestId("court3d-label").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-track"))));
  expect(tracks.sort()).toEqual(fixture.players.map((p) => p.track_id).sort());
  // velocidad en km/h en cada etiqueta
  for (const txt of await page.getByTestId("court3d-label").allInnerTexts()) expect(txt).toMatch(/\d+(\.\d)?\s*km\/h/);
  expect(problems()).toEqual([]);
});

test("fastest_player_gets_accent_ring", async ({ page }) => {
  const t = 2;
  const frame = fixture.frames.find((f) => Math.abs(f.t - t) < 1e-6)!;
  const fastest = [...frame.players].sort((a, b) => b.speed_kmh - a.speed_kmh)[0].track_id;
  // la fixture en t=2 no tiene al poseedor (track 1) como el más rápido: la prueba discrimina
  expect(fastest).not.toBe(1);
  const { court } = await openLab(page, `t=${t}&playing=0`);
  await expect(court).toHaveAttribute("data-fastest-track", String(fastest));
  const marked = page.locator('[data-testid="court3d-label"][data-fastest="true"]');
  await expect(marked).toHaveCount(1);
  await expect(marked).toHaveAttribute("data-track", String(fastest));
  // el anillo es el ÚNICO elemento color --accent dentro de la escena 3D
  await expect(court).toHaveAttribute("data-accent-count", "1");
});

test("labels_never_show_raw_track_ids", async ({ page }) => {
  await openLab(page, "t=0&playing=0");
  const labels = page.getByTestId("court3d-label");
  await expect(labels).toHaveCount(fixture.players.length);
  for (const p of fixture.players) {
    const label = page.locator(`[data-testid="court3d-label"][data-track="${p.track_id}"]`);
    const shown = (await label.locator("[data-track-name]").innerText()).trim();
    if (p.player_code) expect(shown).toBe(p.player_code);
    else {
      expect(shown).toMatch(/^Jugador \d+$/);
      // invitados numerados entre invitados: nunca el track id crudo
      expect(shown).not.toBe(`Jugador ${p.track_id}`);
    }
    if (!p.player_code) expect(shown.replace(/^Jugador /, "")).not.toBe(String(p.track_id));
    // el texto completo de la etiqueta (nombre + velocidad) tampoco lleva el id
    expect(await label.innerText()).not.toMatch(new RegExp(`(?:id|track)\\s*#?\\s*${p.track_id}`, "i"));
  }
});

test("reduced_motion_locks_camera", async ({ page }) => {
  // control: sin reduced motion la cámara de transmisión sigue el juego
  const free = await openLab(page, "t=0&playing=1");
  await expect(free.court).toHaveAttribute("data-camera-mode", "broadcast");
  const a0 = await free.court.getAttribute("data-camera");
  await page.waitForTimeout(2500);
  const a1 = await free.court.getAttribute("data-camera");
  expect(a1).not.toBe(a0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const locked = await openLab(page, "t=0&playing=1");
  await expect(locked.court).toHaveAttribute("data-camera-mode", "fixed");
  const b0 = await locked.court.getAttribute("data-camera");
  await page.waitForTimeout(2500);
  const b1 = await locked.court.getAttribute("data-camera");
  expect(b1).toBe(b0);
  // el juego sí avanzó (no es una cámara quieta porque la escena está en pausa)
  expect(Number(await locked.court.getAttribute("data-t"))).toBeGreaterThan(0.5);
});
