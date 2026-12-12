import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

// CS-044: «Estás en cancha» y aviso de resumen listo. Todo está simulado: Supabase (REST + Realtime),
// Notification y vibrate. Ninguna petición sale a la red real.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } });

const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "*",
};

type Row = Record<string, unknown>;
type Backend = { session: Row; pushSession(patch: Row): void; sessionReads: number };

async function mockBackend(page: Page, status: string): Promise<Backend> {
  const b: Backend = {
    session: { id: SESSION_ID, player_id: UID, status, stage: null, progress: 0, error: null, started_at: new Date().toISOString() },
    pushSession: () => {},
    sessionReads: 0,
  };
  const player = { id: UID, player_code: CODE, display_name: "Jugador", avatar_spec: SPEC, selfie_path: `${UID}/selfie.jpg`, avatar_png_path: `${UID}/avatar.png` };
  const json = (route: Route, body: unknown, code = 200) => route.fulfill({ status: code, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const user = { id: UID, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: UID, role: "authenticated", exp: 4_102_444_800, is_anonymous: true }),
  ).toString("base64url")}.firma`;
  const authSession = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: 4_102_444_800, refresh_token: "refresh", user };

  await page.route(/\/(auth|rest|storage)\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (url.pathname.startsWith("/auth/v1/")) return json(route, url.pathname.endsWith("/user") ? user : authSession);
    if (url.pathname.startsWith("/storage/v1/")) return json(route, { Key: url.pathname, Id: "obj" });
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "courts") return json(route, [{ id: "demo-court", name: "Cancha demo" }]);
    if (table === "players") return json(route, [player]);
    if (table === "sessions" && req.method() === "GET") {
      b.sessionReads += 1;
      return json(route, [b.session]);
    }
    return json(route, { message: `sin mock para ${req.method()} ${url.pathname}` }, 500);
  });

  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    let join: { topic: string; ref: unknown } | null = null;
    let arrays = false;
    const send = (topic: string, event: string, payload: unknown, ref: unknown = null) =>
      ws.send(JSON.stringify(arrays ? [null, ref, topic, event, payload] : { topic, event, payload, ref }));
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      arrays = Array.isArray(m);
      const [topic, event, payload, ref] = arrays ? [m[2], m[3], m[4], m[1]] : [m.topic, m.event, m.payload, m.ref];
      if (event === "phx_join") {
        join = { topic, ref };
        const cfg = (payload?.config?.postgres_changes ?? []) as Row[];
        send(topic, "phx_reply", { status: "ok", response: { postgres_changes: cfg.map((c, i) => ({ ...c, id: i + 1 })) } }, ref);
      } else if (event === "heartbeat") {
        send("phoenix", "phx_reply", { status: "ok", response: {} }, ref);
      }
    });
    b.pushSession = (patch) => {
      b.session = { ...b.session, ...patch };
      if (!join) return;
      send(join.topic, "postgres_changes", {
        ids: [1],
        data: { schema: "public", table: "sessions", type: "UPDATE", commit_timestamp: new Date().toISOString(), columns: [], record: b.session, old_record: {}, errors: null },
      });
    };
  });

  // El resumen se renderiza en el servidor: se sustituye el documento.
  await page.route(/\/s\/[0-9a-f-]{36}(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Resumen</title><h1>Resumen simulado</h1>" }));
  return b;
}

type Rec = { kind: string; data?: unknown };

/** Sustituye Notification y navigator.vibrate; cada uso se registra en el servidor de pruebas (sobrevive a navegaciones). */
async function fakeBrowserApis(page: Page, permission: "default" | "granted" | "denied") {
  const log: Rec[] = [];
  await page.exposeFunction("__rec", (kind: string, data?: unknown) => {
    log.push({ kind, data });
  });
  await page.addInitScript((initial) => {
    const w = window as unknown as Record<string, unknown> & { __rec: (k: string, d?: unknown) => void };
    class FakeNotification {
      static permission = initial;
      static requestPermission() {
        w.__rec("requestPermission");
        FakeNotification.permission = "granted";
        return Promise.resolve("granted");
      }
      onclick: (() => void) | null = null;
      constructor(title: string, opts?: { body?: string }) {
        w.__rec("notification", { title, body: opts?.body });
      }
      close() {}
    }
    w.Notification = FakeNotification;
    (navigator as unknown as { vibrate: (p: unknown) => boolean }).vibrate = (pattern) => {
      w.__rec("vibrate", pattern);
      return true;
    };
  }, permission);
  return log;
}

test("status_changes_without_user_action", async ({ page }) => {
  const b = await mockBackend(page, "recording");
  await fakeBrowserApis(page, "default");
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Estás en cancha" })).toBeVisible();
  await expect(page.getByTestId("step-oncourt")).toContainText("Guarda el teléfono y juega normal");
  await expect(page.getByTestId("step-oncourt")).toContainText(CODE);

  // Realtime: en cancha → procesando, sin tocar nada
  b.pushSession({ status: "processing", stage: "Siguiendo a los jugadores", progress: 40 });
  await expect(page.getByTestId("oncourt-status")).toContainText("Procesando", { timeout: 15_000 });
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");

  // Respaldo: el cambio llega solo por sondeo (el servidor no lo empuja por Realtime)
  const reads = b.sessionReads;
  b.session = { ...b.session, progress: 70 };
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "70", { timeout: 15_000 });
  expect(b.sessionReads).toBeGreaterThan(reads);
});

test("notifies_when_summary_is_ready", async ({ page }) => {
  const b = await mockBackend(page, "processing");
  const log = await fakeBrowserApis(page, "granted");
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("oncourt-status")).toContainText("Procesando", { timeout: 30_000 });
  expect(log.filter((r) => r.kind === "notification")).toHaveLength(0);

  b.pushSession({ status: "ready", progress: 100 });
  await expect(page).toHaveTitle("Tu resumen está listo", { timeout: 15_000 });
  await expect.poll(() => log.filter((r) => r.kind === "notification").length).toBe(1);
  expect(log.find((r) => r.kind === "notification")?.data).toMatchObject({ title: "Tu resumen está listo" });
  await expect.poll(() => log.some((r) => r.kind === "vibrate")).toBe(true);
  // y lleva al resumen
  await page.waitForURL(new RegExp(`/s/${SESSION_ID}$`), { timeout: 15_000 });
  expect(log.filter((r) => r.kind === "notification")).toHaveLength(1);
});

test("never_asks_notification_permission_on_load", async ({ page }) => {
  const b = await mockBackend(page, "recording");
  const log = await fakeBrowserApis(page, "default");
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  b.pushSession({ status: "processing", progress: 10 });
  await expect(page.getByTestId("oncourt-status")).toContainText("Procesando", { timeout: 15_000 });
  await page.waitForTimeout(500);
  expect(log.filter((r) => r.kind === "requestPermission")).toHaveLength(0);

  // se pide solo con un toque
  await page.getByRole("button", { name: "Avisarme cuando esté listo" }).click();
  await expect.poll(() => log.filter((r) => r.kind === "requestPermission").length).toBe(1);
  await expect(page.getByRole("button", { name: "Avisarme cuando esté listo" })).toHaveCount(0);

  // con el permiso concedido por ese toque, al terminar sí avisa
  b.pushSession({ status: "ready", progress: 100 });
  await expect.poll(() => log.filter((r) => r.kind === "notification").length).toBe(1);
});

test("title_accent_not_covered_by_scene", async ({ page }) => {
  await mockBackend(page, "recording");
  await fakeBrowserApis(page, "default");
  await page.goto("/c/demo-court");
  const h1 = page.getByRole("heading", { name: "Estás en cancha" });
  await expect(h1).toBeVisible({ timeout: 30_000 });
  const m = await h1.evaluate((el) => {
    const cs = getComputedStyle(el);
    const scene = el.closest("[data-testid=step-oncourt]")!.firstElementChild!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const px = parseFloat(cs.fontSize);
    // el acento de «Á» sube por encima de la caja de línea: debe caber en el h1 y quedar encima de la escena
    const probe = document.elementFromPoint(r.left + r.width / 2, r.top + 1);
    return { lh: parseFloat(cs.lineHeight) / px, top: r.top, sceneBottom: scene.bottom, onTop: !!probe && (el === probe || el.contains(probe)) };
  });
  expect(m.lh).toBeGreaterThanOrEqual(1.1);
  expect(m.top).toBeGreaterThanOrEqual(m.sceneBottom - 1);
  expect(m.onTop).toBe(true);
});
