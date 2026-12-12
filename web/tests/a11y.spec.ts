import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page, type Route } from "@playwright/test";

// CS-046: accesibilidad del camino del jugador. Supabase y /api/avatar están simulados; nada sale a la red real.
test.use({
  viewport: { width: 390, height: 844 },
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  },
});
test.setTimeout(90_000);

const UID = "11111111-2222-4333-8444-555555555555";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "*",
};

type Row = Record<string, unknown>;

/** Supabase (auth, REST, storage, Realtime) y /api/avatar simulados. `avatarFailures` falla las primeras N llamadas. */
async function mockBackend(page: Page, opts: { avatarFailures?: number } = {}) {
  let failures = opts.avatarFailures ?? 0;
  let player: Row | null = null;
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const user = { id: UID, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: UID, role: "authenticated", exp: 4_102_444_800, is_anonymous: true }),
  ).toString("base64url")}.firma`;
  const authSession = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: 4_102_444_800, refresh_token: "refresh", user };

  await page.route(/\/(auth|rest|storage)\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.startsWith("/auth/v1/")) return json(route, url.pathname.endsWith("/user") ? user : authSession);
    if (url.pathname.startsWith("/storage/v1/")) return json(route, { Key: url.pathname, Id: "obj", url: `${url.pathname.replace("/storage/v1", "")}?token=tok` });
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "courts") {
      const id = (url.searchParams.get("id") ?? "").replace("eq.", "");
      return json(route, id === "demo-court" ? [{ id, name: "Cancha demo" }] : []);
    }
    if (table === "players") {
      if (method === "GET") return json(route, player ? [player] : []);
      if (method === "POST") {
        player = { id: UID, player_code: CODE, display_name: "Jugador", avatar_spec: null, selfie_path: null, avatar_png_path: null };
        return json(route, [player], 201);
      }
      player = { ...player, ...(JSON.parse(req.postData() ?? "{}") as Row) };
      return req.headers()["prefer"]?.includes("return=representation") ? json(route, [player]) : route.fulfill({ status: 204, headers: CORS });
    }
    if (table === "sessions") return json(route, []);
    return json(route, { message: `sin mock para ${method} ${url.pathname}` }, 500);
  });
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, () => {});
  await page.route("**/api/avatar", (route) => {
    if (failures > 0) {
      failures -= 1;
      return json(route, { error: "El servicio de avatares falló. Intenta de nuevo.", retryable: true }, 502);
    }
    return json(route, { avatar_spec: SPEC });
  });
}

/** Violaciones serias o críticas de axe en la pantalla actual, resumidas para el mensaje del test. */
async function seriousViolations(page: Page) {
  // axe mide el contraste con la opacidad actual: espera a que terminen las entradas animadas finitas
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

test("demo_path_has_no_serious_axe_violations", async ({ page }) => {
  await mockBackend(page);
  const screens: { name: string; url: string; ready: () => Promise<void> }[] = [
    { name: "check-in (cámara)", url: "/c/demo-court", ready: () => expect(page.getByTestId("step-camera")).toBeVisible() },
    { name: "demo (subir foto)", url: "/demo", ready: () => expect(page.getByTestId("photo-input")).toBeEnabled() },
    { name: "resumen (fixture)", url: "/s/demo-session?fixture=1", ready: () => expect(page.getByRole("heading").first()).toBeVisible() },
    { name: "pantalla de la cancha (QR)", url: "/court/demo-court/qr", ready: () => expect(page.getByTestId("qr-code").first()).toBeVisible() },
  ];
  const found: string[] = [];
  for (const s of screens) {
    await page.goto(s.url);
    await s.ready();
    found.push(...(await seriousViolations(page)).map((v) => `${s.name}: ${v}`));
  }
  expect(found, found.join("\n")).toEqual([]);
});

test("check_in_steps_have_no_serious_axe_violations", async ({ page }) => {
  await mockBackend(page, { avatarFailures: 1 });
  const found: string[] = [];
  const scan = async (name: string) => found.push(...(await seriousViolations(page)).map((v) => `${name}: ${v}`));

  await page.goto("/c/demo-court");
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByTestId("photo-preview")).toBeVisible();
  await scan("revisión de la foto");
  await page.getByRole("button", { name: "Usar esta foto" }).click();

  // estado de error con reintento
  await expect(page.getByTestId("step-error")).toBeVisible();
  await scan("error del avatar");
  await page.getByRole("button", { name: "Reintentar" }).click();

  await expect(page.getByTestId("step-style")).toBeVisible({ timeout: 30_000 });
  await scan("leemos tu estilo");
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("canvas").first()).toBeVisible();
  await scan("revelado");
  expect(found, found.join("\n")).toEqual([]);
});

test("screens_have_loading_error_and_empty_states", async ({ page }) => {
  // vacío / no encontrado: un enlace de resumen que no existe
  await page.goto("/s/no-existe");
  await expect(page.getByTestId("summary-error")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No encontramos esta sesión" })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  // carga: el check-in anuncia que prepara la sesión mientras Supabase responde
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await mockBackend(page);
  await page.route(/\/auth\/v1\//, async (route) => {
    await gate;
    await route.fallback();
  });
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("step-boot")).toHaveAttribute("role", "status");
  release();
  await expect(page.getByTestId("step-camera")).toBeVisible();

  // error con reintento: el servicio de avatares falla y el botón «Reintentar» queda disponible
  const page2 = await page.context().newPage();
  await mockBackend(page2, { avatarFailures: 1 });
  await page2.goto("/c/demo-court");
  await page2.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await page2.getByRole("button", { name: "Usar esta foto" }).click();
  await expect(page2.getByTestId("step-error")).toContainText("El servicio de avatares falló");
  await expect(page2.getByRole("button", { name: "Reintentar" })).toBeEnabled();
});

test("keyboard_reaches_controls_with_visible_focus", async ({ page }) => {
  await mockBackend(page);
  await page.goto("/demo");
  await expect(page.getByTestId("photo-input")).toBeEnabled();
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      // <nextjs-portal> es el indicador del modo dev de Next, no una pantalla de USports
      if (!el || el === document.body || el.tagName.toLowerCase() === "nextjs-portal") return null;
      // el input de archivo es sr-only: el foco visible lo muestra su etiqueta
      const target = el.matches("input[type=file]") ? (el.closest("label") ?? el) : el;
      const own = getComputedStyle(el);
      const lab = getComputedStyle(target);
      const ring = (s: CSSStyleDeclaration) => s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
      const labelHasRing = target !== el && target.matches(":has(:focus-visible)") && (ring(lab) || lab.boxShadow !== "none" || lab.borderColor !== "");
      return { name: `${el.tagName.toLowerCase()}:${(el.textContent ?? "").trim().slice(0, 30) || el.getAttribute("data-testid") || ""}`, visible: ring(own) || labelHasRing };
    });
    if (!focus) continue;
    expect(focus.visible, `sin foco visible en ${focus.name}`).toBe(true);
    seen.add(focus.name);
  }
  expect(seen.size, "el teclado debe recorrer al menos un control de la pantalla").toBeGreaterThan(0);
});

test("reduced_motion_disables_animations", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockBackend(page);

  const running = (p: Page) =>
    p.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== 0)
        .filter((a) => {
          const t = a.effect?.getComputedTiming();
          // las transiciones de 0.01 ms de la regla de movimiento reducido ya terminaron
          return (t?.duration as number) > 1;
        })
        .map((a) => `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? "animación"}`),
    );

  for (const url of ["/c/demo-court", "/demo", "/court/demo-court/qr", "/s/demo-session?fixture=1"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    expect(await running(page), `animaciones activas en ${url}`).toEqual([]);
  }

  // el revelado del check-in muestra la imagen final, sin escena 3D animada
  await page.goto("/c/demo-court");
  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await page.getByRole("button", { name: "Usar esta foto" }).click();
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  expect(await running(page), "animaciones activas en el revelado").toEqual([]);
});
