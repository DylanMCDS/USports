import { test, expect } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "..");
const API = path.join(process.cwd(), "src", "app", "api");

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return routes(p);
    return f === "route.ts" ? [path.relative(API, dir).split(path.sep).join("/")] : [];
  });
}

// Clasificación explícita: una ruta nueva en src/app/api rompe este test hasta que alguien decida si es pública o privada.
const PUBLIC_ROUTES = ["health", "share/[id]", "court/[courtId]/scene", "demo/tracks"];
const PRIVATE_ROUTES = ["avatar", "demo/process"]; // requieren sesión de jugador o token

// El estado publica solo disponibilidad. Las demás rutas requieren rol de
// organizador, sesión, código de emparejamiento o token de dispositivo.
PUBLIC_ROUTES.push("kiosk/[courtId]/status");
PRIVATE_ROUTES.push(
  "court/[courtId]/calibration",
  "kiosk/[courtId]/heartbeat",
  "kiosk/[courtId]/pairing-code",
  "kiosk/[courtId]/photo",
  "kiosk/pair",
  "kiosk/turn",
);

test("kiosk_and_calibration_require_authorization", async ({ request }) => {
  const calibration = await request.put("/api/court/demo-court/calibration", { data: {} });
  expect(calibration.status()).toBe(401);
  const pair = await request.post("/api/kiosk/pair", { data: {} });
  expect(pair.status()).toBe(400);
  for (const route of ["demo-court/pairing-code", "demo-court/heartbeat", "demo-court/photo", "turn"]) {
    const response = await request.post("/api/kiosk/" + route, { data: { court_id: "demo-court" } });
    // Sin almacén configurado el dispositivo tampoco puede autenticarse.
    expect([401, 503], route).toContain(response.status());
    expect(Object.keys(await response.json()), route).toEqual(["error"]);
  }
});

const migrations = () =>
  readdirSync(path.join(ROOT, "supabase", "migrations"))
    .sort()
    .map((f) => readFileSync(path.join(ROOT, "supabase", "migrations", f), "utf8"))
    .join("\n");

test("private_media_is_never_public", async ({ request }) => {
  // todas las rutas de /api están clasificadas
  expect(routes(API).sort()).toEqual([...PUBLIC_ROUTES, ...PRIVATE_ROUTES].sort());

  // buckets: selfies, videos y worker privados; solo avatars, highlights y share públicos
  const sql = migrations();
  const publicBuckets = [...sql.matchAll(/\(\s*'(\w+)'\s*,\s*'\1'\s*,\s*true\b/g)].map((m) => m[1]).sort();
  expect(publicBuckets).toEqual(["avatars", "highlights", "share"]);
  for (const b of ["selfies", "videos", "worker"]) expect(sql).toMatch(new RegExp(`\\('${b}',\\s*'${b}',\\s*false`));
  expect(sql).not.toMatch(/to anon[^;]*storage\.objects|storage\.objects[^;]*to anon/i); // anon jamás lee objetos

  // las rutas privadas no responden a un visitante sin sesión
  const avatar = await request.post("/api/avatar", { data: { selfie_path: "otro-jugador/selfie.jpg" } });
  // (sin Supabase configurado en CI responde 500 por configuración: igualmente jamás entrega nada)
  expect(avatar.status()).toBeGreaterThanOrEqual(400);
  expect(await avatar.text()).not.toMatch(/avatar_spec"\s*:\s*\{/);
  const proc = await request.post("/api/demo/process", { data: {} });
  expect(proc.status()).toBeGreaterThanOrEqual(400);
  expect(await proc.text()).not.toMatch(/metrics|recap/);
});

test("public_endpoints_expose_only_shareable_assets", async ({ page, request }) => {
  const banned = ["selfie_path", "video_path", "tracks_path", "/object/sign/", "token=", "service_role"];
  for (const url of ["/s/fixture?fixture=1&public=1", "/", "/demo"]) {
    const html = await (await request.get(url)).text();
    for (const b of banned) expect(html, `${url} contiene ${b}`).not.toContain(b);
  }
  // la tarjeta para compartir es solo una imagen
  const card = await request.get("/api/share/fixture?format=square&fixture=1");
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
  // la vista pública no carga foto ni video original
  const reqs: string[] = [];
  page.on("request", (r) => reqs.push(r.url()));
  await page.goto("/s/fixture?fixture=1&public=1");
  await expect(page.getByTestId("summary-stats")).toBeVisible();
  expect(reqs.filter((u) => /selfie|video_path|\/videos\//.test(u))).toEqual([]);
  // la escena de una cancha no trae datos privados
  const scene = await request.get("/api/court/demo-court/scene");
  const body = await scene.text();
  for (const b of banned) expect(body).not.toContain(b);
});

test("a_summary_never_contains_another_players_data", async ({ request }) => {
  // la función pública une la sesión pedida con SU jugador y no devuelve ids internos
  const sql = migrations();
  const fn = sql.slice(sql.lastIndexOf("create or replace function public.get_shared_session"));
  const body = fn.slice(0, fn.indexOf("$$;", fn.indexOf("$$") + 2));
  expect(body).toMatch(/s\.id = p_id/);
  expect(body).toMatch(/p\.id = s\.player_id/);
  expect(body).not.toMatch(/player_id'|selfie_path|video_path|tracks_path/);
  // el resumen público del ejemplo solo habla de su jugador
  const html = await (await request.get("/s/fixture?fixture=1&public=1")).text();
  const codes = new Set(html.match(/\bUS-[0-9A-Z]{4}\b/g) ?? []);
  expect([...codes].every((c) => c === "US-7F3K")).toBe(true);
});
