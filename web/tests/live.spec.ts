import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const tracks = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../public/demo/fixture-tracks.json"), "utf8"),
);
const bboxAt = (frame: number, id: number): number[] =>
  tracks.frames[frame].players.find((p: { track_id: number }) => p.track_id === id).bbox;

type Dbg = {
  t: number;
  highlighted: number[];
  outlined: number[];
  targetBbox: number[] | null;
  interpolated: boolean;
  speedKmh: number | null;
};

async function seek(page: import("@playwright/test").Page, t: number) {
  await page.evaluate(async (time) => {
    const v = document.querySelector("video") as HTMLVideoElement;
    v.pause();
    await new Promise<void>((res) => {
      v.addEventListener("seeked", () => res(), { once: true });
      v.currentTime = time;
    });
  }, t);
  // un frame de dibujo para que el overlay lea el nuevo tiempo
  await page.waitForTimeout(150);
}

const debug = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { __overlayDebug: Dbg }).__overlayDebug);

test("overlay_highlights_only_target_tracks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/court/demo-court/live?fixture=1");
  await expect(page.getByTestId("tracking-overlay")).toBeVisible();
  await page.waitForFunction(() => document.querySelector("video")!.readyState >= 2);
  await seek(page, 1.0);
  const d = await debug(page);
  expect(d.highlighted).toEqual(tracks.target_track_ids);
  expect(d.outlined.sort()).toEqual([5, 8]);
  expect(d.highlighted).not.toContain(5);
  await expect(page.getByTestId("tracking-overlay")).toHaveAttribute("data-highlighted", "3");
  // el canvas realmente dibujó algo (no está vacío)
  const painted = await page.getByTestId("tracking-overlay").evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext("2d")!;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
    return false;
  });
  expect(painted).toBe(true);
});

test("overlay_interpolates_between_track_frames", async ({ page }) => {
  await page.goto("/court/demo-court/live?fixture=1");
  await page.waitForFunction(() => document.querySelector("video")!.readyState >= 2);
  // frames a 10 fps: 0.2 y 0.3 -> 0.25 queda a medio camino (la media del video se redondea al frame de video: 30 fps)
  await seek(page, 0.25);
  const d = await debug(page);
  const a = bboxAt(2, 3);
  const b = bboxAt(3, 3);
  expect(d.targetBbox).not.toBeNull();
  const k = (d.t - 0.2) / 0.1;
  expect(k).toBeGreaterThan(0.2);
  expect(k).toBeLessThan(0.8);
  expect(d.interpolated).toBe(true);
  d.targetBbox!.forEach((v, i) => expect(v).toBeCloseTo(a[i] + (b[i] - a[i]) * k, 3));
  // y se mueve: en t distinto la caja es distinta
  await seek(page, 0.5);
  const d2 = await debug(page);
  expect(d2.targetBbox![0]).toBeGreaterThan(d.targetBbox![0]);
});
