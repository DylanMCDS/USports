import { expect, test, type Page } from "@playwright/test";

/**
 * Pantalla Espejo (CS-079). Sin cámara real ni MediaPipe: `window.__USPORTS_POSE_SOURCE__` entrega cuadros de
 * landmarks grabados (33 por persona, normalizados) y los colores de su ropa.
 */
type Lm = { x: number; y: number; visibility: number };

// índice BlazePose de cada punto COCO-17
const BLAZE = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

function person(cx: number, armsUp = false): Lm[] {
  const coco: [number, number][] = [
    [cx, 0.15], [cx + 0.012, 0.14], [cx - 0.012, 0.14], [cx + 0.025, 0.15], [cx - 0.025, 0.15],
    [cx + 0.06, 0.25], [cx - 0.06, 0.25],
    armsUp ? [cx + 0.07, 0.14] : [cx + 0.07, 0.37], armsUp ? [cx - 0.07, 0.14] : [cx - 0.07, 0.37],
    armsUp ? [cx + 0.075, 0.03] : [cx + 0.07, 0.48], armsUp ? [cx - 0.075, 0.03] : [cx - 0.07, 0.48],
    [cx + 0.04, 0.5], [cx - 0.04, 0.5], [cx + 0.045, 0.68], [cx - 0.045, 0.68], [cx + 0.045, 0.86], [cx - 0.045, 0.86],
  ];
  const lm: Lm[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.05 }));
  coco.forEach(([x, y], i) => (lm[BLAZE[i]] = { x, y, visibility: 0.95 }));
  return lm;
}

async function fakeSource(page: Page, frames: { people: Lm[][] }[]) {
  await page.addInitScript(
    (src) => {
      (window as unknown as { __USPORTS_POSE_SOURCE__: unknown }).__USPORTS_POSE_SOURCE__ = src;
    },
    {
      fps: 15,
      frames,
      colors: [
        { top: "#d02030", bottom: "#1d2733" },
        { top: "#f2c230", bottom: "#2040c0" },
      ],
    },
  );
}

test("mirror_page_shows_one_avatar_per_person", async ({ page }) => {
  await fakeSource(page, [
    { people: [person(0.3), person(0.7)] },
    { people: [person(0.31, true), person(0.69)] },
  ]);
  await page.goto("/court/demo-court/mirror");
  const mirror = page.getByTestId("mirror");
  await expect(mirror).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  await expect(mirror).toHaveAttribute("data-people", "2", { timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Espejo" })).toBeVisible();
  await expect(page.getByText("El video no sale de este equipo")).toBeVisible();
  await expect(page.getByText("Párate frente a la cámara")).toBeHidden();

  // todos salen de cuadro: a los 1.5 s ya no hay avatares y vuelve la invitación
  await page.evaluate(() => {
    (window as unknown as { __USPORTS_POSE_SOURCE__: { frames: unknown[] } }).__USPORTS_POSE_SOURCE__.frames = [{ people: [] }];
  });
  await expect(mirror).toHaveAttribute("data-people", "0", { timeout: 6_000 });
  await expect(page.getByText("Párate frente a la cámara")).toBeVisible();
});

test("mirror_page_sends_no_frames_over_network", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.postData()) sent.push(`${r.method()} ${r.url()}`);
  });
  await fakeSource(page, [{ people: [person(0.5)] }]);
  await page.goto("/court/demo-court/mirror");
  const mirror = page.getByTestId("mirror");
  await expect(mirror).toHaveAttribute("data-ready", "true", { timeout: 30_000 });
  await expect(mirror).toHaveAttribute("data-people", "1", { timeout: 10_000 });
  await page.waitForTimeout(2_000);
  expect(sent).toEqual([]);
});

test("mirror_page_explains_denied_camera", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __gumCalls: number };
    w.__gumCalls = 0;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => {
          w.__gumCalls++;
          return Promise.reject(new DOMException("Permiso denegado", "NotAllowedError"));
        },
      },
    });
  });
  await page.goto("/court/demo-court/mirror");
  await expect(page.getByRole("heading", { name: "Sin permiso de cámara" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("El video no sale de este equipo")).toBeVisible();
  const retry = page.getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  // en dev, React monta el efecto dos veces: se compara antes y después del clic
  const calls = () => page.evaluate(() => (window as unknown as { __gumCalls: number }).__gumCalls);
  const before = await calls();
  expect(before).toBeGreaterThanOrEqual(1);
  await retry.click();
  await expect.poll(calls).toBe(before + 1);
});
