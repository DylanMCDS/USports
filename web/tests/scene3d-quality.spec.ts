import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import type { DataTexture, Mesh, MeshStandardMaterial } from "three";
import { buildCourt } from "../src/components/court3d/CourtMesh";
import { readTokens } from "../src/components/avatar/stage";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

test("court_scene_renders_textured_court_and_hoops", () => {
  for (const half of [false, true]) {
    const court = buildCourt(readTokens(), half);
    try {
      const floor = court.group.getObjectByName("parquet") as Mesh;
      expect(floor).toBeDefined();
      const map = (floor.material as MeshStandardMaterial).map as DataTexture;
      expect(map?.image.width).toBeGreaterThanOrEqual(512);
      expect(new Set(map.image.data!.slice(0, 2048)).size).toBeGreaterThan(16);
      const hoops = court.group.children.filter(o => o.name === "hoop");
      expect(hoops).toHaveLength(half ? 1 : 2);
      for (const hoop of hoops) {
        const net = hoop.getObjectByName("net") as Mesh;
        expect(net.geometry.attributes.position.count).toBeGreaterThan(100);
        expect(hoop.getObjectByName("backboard")).toBeDefined();
      }
    } finally {
      court.dispose();
    }
  }
});

test("avatar_keeps_public_api", async ({ page }) => {
  await page.goto("/avatar-lab?pose=celebrate");
  await expect(page.getByTestId("avatar-ready")).toHaveAttribute("data-ready", "true", { timeout: 60000 });
  await expect(page.locator('[data-avatar-pose="celebrate"] canvas')).toBeVisible();
});

test("scene_respects_reduced_motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const route of ["/court-lab?playing=1", "/avatar-lab?pose=dribble"]) {
    await page.goto(route);
    await expect(page.locator('[data-ready="true"]').first()).toBeAttached({ timeout: 60000 });
    const canvas = page.locator("canvas").first();
    const frame = await canvas.screenshot();
    await page.waitForTimeout(650);
    expect((await canvas.screenshot()).equals(frame)).toBe(true);
  }
});

test("models_stay_under_size_budget", () => {
  const dir = path.resolve("public/models");
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const stat = fs.statSync(path.join(dir, file));
    if (stat.isFile()) expect(stat.size, file).toBeLessThanOrEqual(2_000_000);
  }
});
