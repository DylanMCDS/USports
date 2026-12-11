import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

// Mismo entorno que checkin.spec: cámara falsa y WebGL por software para el revelado.
test.use({
  viewport: { width: 390, height: 844 },
  permissions: ["camera"],
  reducedMotion: "reduce",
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

const SHOTS = path.resolve(__dirname, "../../docs/shots/CS-043");
const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Respuesta simulada de /api/avatar para cada test. */
type Avatar = { status: number; body: unknown; delayMs?: number };

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-expose-headers": "*",
};

type Row = Record<string, unknown>;
type Backend = {
  player: Row | null;
  session: Row | null;
  playerInserts: Row[];
  sessionInserts: Row[];
  uploads: string[];
  avatarCalls: number;
  avatarFailuresLeft: number;
  /** cambia el estado de la sesión y lo empuja por Realtime (websocket falso) */
  pushSession(patch: Row): void;
  /** si es true, las lecturas REST de sessions fallan: solo Realtime puede avanzar la pantalla */
  failSessionReads: boolean;
  avatarRequests: { contentType: string; body: Row }[];
  sessionQueries: string[];
};

/** Supabase y /api/avatar simulados (Supabase copiado de checkin.spec): nada sale a la red real. */
async function mockBackend(page: Page, avatar: Avatar): Promise<Backend> {
  const b: Backend = {
    player: null,
    session: null,
    playerInserts: [],
    sessionInserts: [],
    uploads: [],
    avatarCalls: 0,
    avatarFailuresLeft: 0,
    pushSession: () => {},
    failSessionReads: false,
    avatarRequests: [],
    sessionQueries: [],
  };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const empty = (route: Route) => route.fulfill({ status: 204, headers: CORS });
  const user = { id: UID, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const jwt = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from(
    JSON.stringify({ sub: UID, role: "authenticated", exp: 4_102_444_800, is_anonymous: true }),
  ).toString("base64url")}.firma`;
  const authSession = { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: 4_102_444_800, refresh_token: "refresh", user };

  await page.route(/\/(auth|rest|storage)\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === "OPTIONS") return empty(route);
    const body = req.postData() ?? "";
    const parse = () => {
      try {
        const v = JSON.parse(body);
        return (Array.isArray(v) ? v[0] : v) as Row;
      } catch {
        return {};
      }
    };
    if (url.pathname.startsWith("/auth/v1/")) {
      if (url.pathname.endsWith("/user")) return json(route, user);
      return json(route, authSession);
    }
    if (url.pathname.startsWith("/storage/v1/")) {
      b.uploads.push(url.pathname.replace("/storage/v1/object/", ""));
      return json(route, { Key: url.pathname, Id: "obj" });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "courts") {
      const id = (url.searchParams.get("id") ?? "").replace("eq.", "");
      return json(route, id === "demo-court" ? [{ id, name: "Cancha demo" }] : []);
    }
    if (table === "players") {
      if (method === "GET") return json(route, b.player ? [b.player] : []);
      if (method === "POST") {
        const row = parse();
        b.playerInserts.push(row);
        b.player = { ...row, player_code: CODE, display_name: "Jugador", avatar_spec: null, selfie_path: null, avatar_png_path: null };
        return json(route, [b.player], 201);
      }
      if (method === "PATCH") {
        b.player = { ...b.player, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.player]) : empty(route);
      }
    }
    if (table === "sessions") {
      if (method === "GET") {
        b.sessionQueries.push(url.search);
        if (b.failSessionReads) return json(route, { message: "lectura bloqueada por el test" }, 503);
        return json(route, b.session ? [b.session] : []);
      }
      if (method === "POST") {
        const row = parse();
        b.sessionInserts.push(row);
        b.session = { id: SESSION_ID, player_id: UID, status: "checked_in", stage: null, progress: 0, error: null, ...row };
        return json(route, [b.session], 201);
      }
      if (method === "PATCH") {
        b.session = { ...b.session, ...parse() };
        return req.headers()["prefer"]?.includes("return=representation") ? json(route, [b.session]) : empty(route);
      }
    }
    return json(route, { message: `sin mock para ${method} ${url.pathname}` }, 500);
  });

  await page.route("**/api/avatar", async (route) => {
    b.avatarCalls += 1;
    if (avatar.delayMs) await new Promise((r) => setTimeout(r, avatar.delayMs));
    return json(route, avatar.body, avatar.status);
  });
  return b;
}

async function usePhoto(page: Page) {
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await page.getByTestId("file-input").setInputFiles({ name: "yo.png", mimeType: "image/png", buffer: PIXEL });
  await page.getByRole("button", { name: "Usar esta foto" }).click();
}

test("shows_detected_pieces_and_style_phrase", async ({ page }) => {
  const b = await mockBackend(page, { status: 200, body: { avatar_spec: SPEC }, delayMs: 1500 });
  await usePhoto(page);

  // Mientras responde /api/avatar: skeleton con la forma de la lectura, no un spinner suelto.
  const skeleton = page.getByTestId("style-read-skeleton");
  await expect(skeleton).toBeVisible();
  expect(await skeleton.locator(".skeleton").count()).toBeGreaterThanOrEqual(4);
  await page.screenshot({ path: path.join(SHOTS, "01-leyendo.png") });

  // Después: la frase de estilo y las piezas detectadas.
  const read = page.getByTestId("step-style");
  await expect(read).toBeVisible();
  const shownAt = Date.now();
  await expect(read.getByRole("heading", { level: 1 })).toHaveText(SPEC.signature);
  const piece = (name: string) => read.getByTestId("style-piece").filter({ hasText: name });
  await expect(piece("Playera")).toContainText("Jersey");
  await expect(piece("Playera")).toContainText("#23");
  await expect(piece("Short")).toContainText(/franja/i);
  await expect(piece("Tenis")).toBeVisible();
  await expect(piece("Pelo")).toContainText("Corto");
  await expect(piece("Accesorios")).toContainText("Muñequera");
  await expect(piece("Accesorios")).toContainText("Rodillera");
  await expect(read).not.toContainText(/jersey|knee_sleeve|wristband|undefined/);
  await page.screenshot({ path: path.join(SHOTS, "02-tu-estilo.png") });

  // ~1.5 s y pasa solo al revelado.
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  const held = Date.now() - shownAt;
  expect(held).toBeGreaterThanOrEqual(1100);
  expect(held).toBeLessThan(6000);
  expect(b.avatarCalls).toBe(1);
});

test("half_body_photo_offers_retake", async ({ page }) => {
  // Respuesta real del servidor para una foto sin cuerpo entero (avatar-handler.ts).
  await mockBackend(page, {
    status: 422,
    body: { error: "No te vemos de cuerpo entero. Toma otra foto de pies a cabeza, con buena luz.", retryable: false },
  });
  await usePhoto(page);
  const err = page.getByTestId("step-error");
  await expect(err).toContainText("Aléjate un poco, queremos verte de cuerpo entero");
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, "03-cuerpo-entero.png") });
  await page.getByRole("button", { name: "Tomar otra foto" }).click();
  await expect(page.getByTestId("step-camera")).toBeVisible();
});

test("other_non_retryable_errors_keep_their_message", async ({ page }) => {
  await mockBackend(page, { status: 415, body: { error: "No pudimos leer esa imagen. Prueba con otra foto.", retryable: false } });
  await usePhoto(page);
  const err = page.getByTestId("step-error");
  await expect(err).toContainText("No pudimos leer esa imagen");
  await expect(err).not.toContainText("Aléjate un poco");
});
