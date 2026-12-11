import { test, expect } from "@playwright/test";

// WebGL por software en chromium headless.
test.use({
  launchOptions: {
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  },
});

test("avatar_lab_renders_canvas_without_console_errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto("/avatar-lab");
  const canvas = page.locator("canvas").first();
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId("avatar-ready")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const box = await canvas.boundingBox();
  expect(box!.width).toBeGreaterThan(200);
  expect(box!.height).toBeGreaterThan(200);
  // Ruido de terceros/driver, no del código: THREE.Clock (R3F 9 aún lo usa) y avisos de swiftshader.
  const noise = /Download the React DevTools|\[HMR\]|Fast Refresh|THREE\.Clock: This module has been deprecated|GL Driver Message/;
  expect(problems.filter((p) => !noise.test(p))).toEqual([]);
});

test("png_export_returns_non_empty_image", async ({ page }) => {
  await page.goto("/avatar-lab");
  await expect(page.getByTestId("avatar-ready")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
  await page.getByRole("button", { name: "Exportar PNG" }).click();
  const out = page.getByTestId("png-out");
  await expect(out).toHaveAttribute("src", /^blob:|^data:image\/png/, { timeout: 60_000 });
  const bytes = Number(await page.getByTestId("png-bytes").innerText());
  expect(bytes).toBeGreaterThan(5_000);
  const dims = await out.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  expect(dims[0]).toBeGreaterThan(100);
  expect(dims[1]).toBeGreaterThan(100);
});
