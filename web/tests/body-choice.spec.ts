import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Route } from "@playwright/test";

// Cámara falsa de Chromium + WebGL por software (el revelado y el PNG usan three).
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

// Fuera de git: si cae en docs/shots, cada corrida cambia los PNG versionados y el merge del kit lo rechaza.
const SHOTS = path.resolve(__dirname, "../test-results/CS-078");
const UID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
const CODE = "US-K7M2";
const SPEC = JSON.parse(readFileSync(path.resolve(__dirname, "../src/components/avatar/fixtures/default.json"), "utf8"));
// PNG de 1x1 para el fallback de subir archivo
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

/** Supabase + /api/avatar simulados: ninguna petición sale a la red real. */
async function mockBackend(page: Page, opts: { avatarFailures?: number } = {}): Promise<Backend> {
  const b: Backend = {
    player: null,
    session: null,
    playerInserts: [],
    sessionInserts: [],
    uploads: [],
    avatarCalls: 0,
    avatarFailuresLeft: opts.avatarFailures ?? 0,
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

  // Realtime: websocket falso que acepta los joins y permite empujar cambios de postgres_changes.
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

  await page.route("**/api/avatar", async (route) => {
    b.avatarCalls += 1;
    const req = route.request();
    b.avatarRequests.push({ contentType: req.headers()["content-type"] ?? "", body: req.postDataJSON() as Row });
    if (b.avatarFailuresLeft > 0) {
      b.avatarFailuresLeft -= 1;
      return json(route, { error: "El servicio de avatares falló. Intenta de nuevo.", retryable: true }, 502);
    }
    return json(route, { avatar_spec: SPEC });
  });
  // El resumen se renderiza en el servidor y consultaría Supabase de verdad: se sustituye el documento.
  await page.route(/\/s\/[0-9a-f-]{36}(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Resumen simulado</h1>" }),
  );
  return b;
}


/** Llega al revelado del check-in y espera a que termine la secuencia. */
async function toReveal(page: Page) {
  await page.goto("/c/demo-court");
  await expect(page.getByTestId("player-code")).toHaveText(CODE);
  await expect.poll(() => page.getByTestId("camera-video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Tomar foto" }).click();
  await expect(page.getByTestId("photo-preview")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Usar esta foto" }).click();
  await expect(page.getByTestId("step-reveal")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-reveal-done=true]")).toBeVisible({ timeout: 15_000 });
}

/** Captura los PNG de avatar que se suben a Storage. */
async function capturePngs(page: Page) {
  const pngs: Buffer[] = [];
  await page.route(/\/storage\/v1\/object\/avatars\//, async (route) => {
    pngs.push(route.request().postDataBuffer() ?? Buffer.alloc(0));
    await route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ Key: "avatars/x", Id: "obj" }) });
  });
  return pngs;
}

const bodyOf = (b: Backend) => (b.player?.avatar_spec as { body?: string } | null | undefined)?.body;

test("reveal_offers_body_choice_and_saves_it", async ({ page }) => {
  const b = await mockBackend(page);
  await toReveal(page);
  const group = page.getByRole("group", { name: "Cuerpo del avatar" });
  const blocky = group.getByRole("button", { name: "Bloques" });
  const round = group.getByRole("button", { name: "Redondo" });
  await expect(blocky).toHaveAttribute("aria-pressed", "true");
  await expect(round).toHaveAttribute("aria-pressed", "false");
  for (const o of [blocky, round]) expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await round.click();
  await expect(round).toHaveAttribute("aria-pressed", "true");
  await expect(blocky).toHaveAttribute("aria-pressed", "false");
  // cambiar de cuerpo no repite el revelado
  await expect(page.locator("[data-reveal-done=true]")).toBeVisible();
  // teclado: la flecha izquierda vuelve a Bloques y la derecha a Redondo
  await round.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(blocky).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(round).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Entrar a la cancha" }).click();
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  expect(bodyOf(b)).toBe("round");
});

test("png_uses_chosen_body", async ({ page }) => {
  const b = await mockBackend(page);
  const pngs = await capturePngs(page);
  await toReveal(page);
  await page.getByRole("group", { name: "Cuerpo del avatar" }).getByRole("button", { name: "Redondo" }).click();
  await page.getByRole("button", { name: "Entrar a la cancha" }).click();
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  expect(bodyOf(b)).toBe("round");
  expect(pngs).toHaveLength(1);
  // el PNG de la celebración es el del cuerpo redondo: se parece más al export de /avatar-lab con ese cuerpo
  const lab = async (body: string) => {
    await page.goto(`/avatar-lab?body=${body}&pose=celebrate`);
    await expect(page.getByTestId("avatar-ready")).toHaveAttribute("data-ready", "true", { timeout: 60_000 });
    await page.getByRole("button", { name: "Exportar PNG" }).click();
    await expect(page.getByTestId("png-out")).toHaveAttribute("src", /^blob:/, { timeout: 60_000 });
    return Number(await page.getByTestId("png-bytes").innerText());
  };
  const sent = pngs[0].length;
  const round = await lab("round");
  const blocky = await lab("blocky");
  expect(Math.abs(sent - round)).toBeLessThan(Math.abs(sent - blocky));
});

test("body_change_after_failed_save_uploads_new_body", async ({ page }) => {
  const b = await mockBackend(page);
  const pngs = await capturePngs(page);
  let fail = true;
  await page.route(/\/rest\/v1\/players/, async (route) => {
    if (route.request().method() === "PATCH" && fail) {
      fail = false;
      return route.fulfill({ status: 500, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ message: "falla del test" }) });
    }
    return route.fallback();
  });
  await toReveal(page);
  await page.getByRole("button", { name: "Entrar a la cancha" }).click();
  await expect(page.getByTestId("step-reveal").getByText("No pudimos guardar tu avatar")).toBeVisible({ timeout: 30_000 });
  expect(pngs).toHaveLength(1); // se subió el PNG de Bloques y falló guardar el perfil
  await page.getByRole("group", { name: "Cuerpo del avatar" }).getByRole("button", { name: "Redondo" }).click();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("step-oncourt")).toBeVisible({ timeout: 30_000 });
  expect(pngs).toHaveLength(2); // el reintento genera el PNG con el cuerpo nuevo
  expect(pngs[1].equals(pngs[0])).toBe(false);
  expect(bodyOf(b)).toBe("round");
});
