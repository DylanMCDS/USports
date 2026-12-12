import { test, expect, type Page } from "@playwright/test";

const COURT = "demo-court";
const SETUP = `/court/${COURT}/setup`;
const NOISE = /Download the React DevTools|\[HMR\]|Fast Refresh/;

function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !NOISE.test(m.text())) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));
  return problems;
}

/** CS-051 todavía no está en main: la tablet se simula en el borde de red. */
async function mockKiosk(page: Page, opts: { online?: boolean } = {}) {
  const posts: string[] = [];
  await page.route(`**/api/kiosk/${COURT}/status`, (r) =>
    r.fulfill({ json: { online: opts.online ?? true, last_seen_at: new Date().toISOString() } }),
  );
  await page.route(`**/api/kiosk/${COURT}/pairing-code`, (r) => {
    posts.push(r.request().method());
    return r.fulfill({ json: { code: "4821-7QX", expires_at: new Date(Date.now() + 600_000).toISOString() } });
  });
  return posts;
}

test.describe("ajustes de la cancha", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("shows_camera_status_with_human_error", async ({ page }) => {
    const problems = watch(page);
    await mockKiosk(page);

    await page.goto(`${SETUP}?fixture=ok`);
    const status = page.getByTestId("camera-status");
    await expect(status).toContainText("Conectada");
    await expect(status).toContainText("24.8 fps");
    await expect(page.getByTestId("camera-thumb")).toBeVisible();
    await expect(page.getByTestId("camera-error")).toHaveCount(0);

    await page.goto(`${SETUP}?fixture=disconnected`);
    await expect(page.getByTestId("camera-status")).toContainText("Sin señal");
    const err = page.getByTestId("camera-error");
    await expect(err).toContainText("No se pudo conectar con la cámara");
    await expect(err).toContainText("Qué hacer");
    // el mensaje es humano: nada de URLs ni trazas
    expect(await err.innerText()).not.toMatch(/rtsp:|http|Traceback|Error:/i);

    await page.goto(`${SETUP}?fixture=none`);
    await expect(page.getByTestId("camera-empty")).toContainText("Esta cancha todavía no tiene cámara fija");
    await expect(page.getByTestId("court-frame")).toBeVisible(); // el encuadre se puede ubicar igual

    await page.goto(`${SETUP}?fixture=loading`);
    await expect(page.getByTestId("setup-loading")).toBeVisible();

    await page.goto(`${SETUP}?fixture=error`);
    await expect(page.getByTestId("setup-error")).toContainText("No pudimos abrir los ajustes");
    expect(problems).toEqual([]);
  });

  test("saves_corners_from_editor", async ({ page }) => {
    const problems = watch(page);
    await mockKiosk(page);
    const bodies: unknown[] = [];
    await page.route(`**/api/court/${COURT}/calibration`, (r) => {
      if (r.request().method() !== "PUT") return r.fallback();
      bodies.push(r.request().postDataJSON());
      return r.fulfill({ json: { ok: true } });
    });

    await page.goto(`${SETUP}?fixture=ok`);
    await expect(page.getByTestId("court-frame")).toBeVisible();
    await expect(page.getByTestId("corner-polygon")).toBeVisible();
    const save = page.getByRole("button", { name: "Guardar encuadre" });
    await expect(save).toBeDisabled(); // sin cambios no hay nada que guardar

    const corner = page.getByTestId("corner-0");
    await corner.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await expect(save).toBeEnabled();
    await save.click();

    await expect(page.getByTestId("save-state")).toContainText("Encuadre guardado");
    expect(bodies).toHaveLength(1);
    const body = bodies[0] as { corners: { x: number; y: number }[]; width_m: number; length_m: number };
    expect(body.corners).toHaveLength(4);
    expect(body.corners[0].x).toBeCloseTo(0.11, 2);
    expect(body.corners[0].y).toBeCloseTo(0.86, 2);
    expect(body.width_m).toBeGreaterThan(0);
    expect(body.length_m).toBeGreaterThan(0);
    await expect(page.getByTestId("corner-polygon")).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("saves_corners_reports_failure", async ({ page }) => {
    await mockKiosk(page);
    await page.route(`**/api/court/${COURT}/calibration`, (r) =>
      r.request().method() === "PUT" ? r.fulfill({ status: 500, json: { error: "x" } }) : r.fallback(),
    );
    await page.goto(`${SETUP}?fixture=ok`);
    await page.getByTestId("corner-1").focus();
    await page.keyboard.press("ArrowLeft");
    await page.getByRole("button", { name: "Guardar encuadre" }).click();
    await expect(page.getByTestId("save-state")).toContainText("No pudimos guardar el encuadre");
  });

  test("shows_pairing_code_and_tablet_status", async ({ page }) => {
    const problems = watch(page);
    const posts = await mockKiosk(page, { online: true });

    await page.goto(`${SETUP}?fixture=ok`);
    const tablet = page.getByTestId("tablet-status");
    await expect(tablet).toContainText("Tablet en línea");
    await expect(page.getByTestId("pairing-code")).toHaveCount(0);

    await page.getByRole("button", { name: "Generar código" }).click();
    await expect(page.getByTestId("pairing-code")).toHaveText("4821-7QX");
    expect(posts).toEqual(["POST"]);

    await expect(page.getByRole("link", { name: "Abrir la tablet" })).toHaveAttribute("href", `/court/${COURT}/tablet`);
    await expect(page.getByRole("link", { name: "Abrir la estación de respaldo" })).toHaveAttribute(
      "href",
      `/court/${COURT}/camera`,
    );
    expect(problems).toEqual([]);
  });

  test("shows_tablet_offline_and_unavailable", async ({ page }) => {
    await mockKiosk(page, { online: false });
    await page.goto(`${SETUP}?fixture=ok`);
    await expect(page.getByTestId("tablet-status")).toContainText("Tablet sin conexión");

    await page.unroute(`**/api/kiosk/${COURT}/status`);
    await page.route(`**/api/kiosk/${COURT}/status`, (r) => r.fulfill({ status: 404, json: {} }));
    await page.reload();
    await expect(page.getByTestId("tablet-status")).toContainText("No pudimos consultar la tablet");
  });

  test("setup_requires_organizer", async ({ page, request }) => {
    // sin sesión de organizador ni token: no hay miniatura, ni estado, ni editor
    await page.goto(SETUP);
    await expect(page.getByTestId("organizer-only")).toContainText("Solo para el organizador");
    await expect(page.getByTestId("camera-status")).toHaveCount(0);
    await expect(page.getByTestId("court-frame")).toHaveCount(0);

    // un token falso tampoco abre la pantalla
    await page.context().addCookies([{ name: "organizer_token", value: "no-es-el-token", url: "http://localhost:3000" }]);
    await page.goto(SETUP);
    await expect(page.getByTestId("organizer-only")).toBeVisible();

    // y la API de calibración rechaza a quien no es organizador
    const corners = [
      { x: 0.1, y: 0.9 },
      { x: 0.9, y: 0.9 },
      { x: 0.8, y: 0.3 },
      { x: 0.2, y: 0.3 },
    ];
    const anon = await request.put(`/api/court/${COURT}/calibration`, { data: { corners, width_m: 15, length_m: 14 } });
    expect(anon.status()).toBe(401);
    const fake = await request.put(`/api/court/${COURT}/calibration`, {
      data: { corners, width_m: 15, length_m: 14 },
      headers: { authorization: "Bearer no-es-el-token" },
    });
    expect(fake.status()).toBe(401);
  });
});
