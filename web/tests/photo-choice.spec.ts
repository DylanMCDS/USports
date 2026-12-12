import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

// CS-054: «¿Dónde te tomas la foto?». Ninguna petición sale a la red real: el estado de la tablet, el turno y
// los eventos de la cancha (`court_events`) están simulados con page.route.
test.use({ viewport: { width: 390, height: 844 } });
test.setTimeout(60_000);

const SHOTS = path.resolve(__dirname, "../test-results/CS-054");
const COURT = "demo-court";
const CODE = "US-K7M2";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS" };

type Turn = { status: "waiting" | "in_turn" | "taken" | "cancelled" | "expired"; position: number; expires_at: string };
type Event = Record<string, unknown> & { seq: number };

async function open(page: Page, o: { status?: { paired: boolean; online: boolean } | number; turn?: Turn } = {}) {
  const b = {
    turn: o.turn ?? ({ status: "in_turn", position: 0, expires_at: new Date(Date.now() + 120_000).toISOString() } as Turn),
    requests: 0,
    cancels: 0,
    events: [] as Event[],
  };
  await page.route(`**/api/kiosk/${COURT}/status`, async (route) => {
    const s = o.status ?? { paired: true, online: true };
    if (typeof s === "number") return route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify({ error: "no_disponible" }) });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(s) });
  });
  await page.route(/\/api\/kiosk\/turn/, async (route) => {
    const m = route.request().method();
    if (m === "POST") b.requests += 1;
    if (m === "DELETE") {
      b.cancels += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b.turn) });
  });
  await page.route(/\/rest\/v1\/rpc\/court_events/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const { after_seq } = req.postDataJSON() as { after_seq: number };
    await route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(b.events.filter((e) => e.seq > after_seq)) });
  });
  await page.goto(`/court/${COURT}/photo-choice-lab`);
  return b;
}

const tabletOption = (p: Page) => p.getByRole("button", { name: /En la tablet de la cancha/ });
const phoneOption = (p: Page) => p.getByRole("button", { name: /Con mi celular/ });

test("offers_tablet_and_phone_options", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "¿Dónde te tomas la foto?" })).toBeVisible();
  const [t, ph] = [tabletOption(page), phoneOption(page)];
  await expect(t).toBeVisible();
  await expect(ph).toBeVisible();
  // la tablet va primero
  const [ty, py] = [(await t.boundingBox())!.y, (await ph.boundingBox())!.y];
  expect(ty).toBeLessThan(py);
  // opciones grandes y tocables
  expect((await t.boundingBox())!.height).toBeGreaterThanOrEqual(72);
  expect((await ph.boundingBox())!.height).toBeGreaterThanOrEqual(72);
  await page.screenshot({ path: path.join(SHOTS, "choice-390.png") });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(t).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, "1280.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await ph.click();
  await expect(page.getByTestId("lab-result")).toHaveText("celular");
});

test("hides_tablet_option_when_no_tablet_online", async ({ page }) => {
  await open(page, { status: { paired: true, online: false } });
  // sin tablet en línea se va directo al celular, sin preguntar
  await expect(page.getByTestId("lab-result")).toHaveText("celular");
  await expect(tabletOption(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "¿Dónde te tomas la foto?" })).toHaveCount(0);
});

test("falls_back_to_phone_when_status_fails", async ({ page }) => {
  await open(page, { status: 503 });
  await expect(page.getByTestId("lab-result")).toHaveText("celular");
});

test("advances_when_tablet_uploads_photo", async ({ page }) => {
  const b = await open(page);
  await tabletOption(page).click();
  await expect(page.getByText("Ponte frente a la tablet · eres el siguiente")).toBeVisible();
  expect(b.requests).toBe(1);
  await page.screenshot({ path: path.join(SHOTS, "waiting-390.png") });
  await expect(page.getByTestId("lab-result")).toHaveCount(0);
  // la tablet sube la foto: el turno pasa a `taken`
  b.turn = { status: "taken", position: 0, expires_at: b.turn.expires_at };
  await expect(page.getByTestId("lab-result")).toHaveText("tablet", { timeout: 15_000 });
  await expect(page.getByText("Leemos tu estilo")).toBeVisible();
});

test("shows_place_in_line_when_others_wait", async ({ page }) => {
  await open(page, { turn: { status: "waiting", position: 1, expires_at: new Date(Date.now() + 600_000).toISOString() } });
  await tabletOption(page).click();
  await expect(page.getByText("Hay 1 persona antes que tú")).toBeVisible();
});

test("can_switch_to_phone_while_waiting", async ({ page }) => {
  const b = await open(page, { turn: { status: "waiting", position: 2, expires_at: new Date(Date.now() + 600_000).toISOString() } });
  await tabletOption(page).click();
  await expect(page.getByText("Hay 2 personas antes que tú")).toBeVisible();
  await page.getByRole("button", { name: "Mejor con mi celular" }).click();
  await expect(page.getByTestId("lab-result")).toHaveText("celular");
  expect(b.cancels).toBe(1); // libera su lugar en la fila
});

test("expired_turn_offers_retry_or_phone", async ({ page }) => {
  const b = await open(page);
  await tabletOption(page).click();
  await expect(page.getByText("Ponte frente a la tablet · eres el siguiente")).toBeVisible();
  b.turn = { status: "expired", position: 0, expires_at: b.turn.expires_at };
  await expect(page.getByText("Se acabó tu turno")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("lab-result")).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, "expired-390.png") });
  b.turn = { status: "in_turn", position: 0, expires_at: new Date(Date.now() + 120_000).toISOString() };
  await page.getByRole("button", { name: "Pedir turno otra vez" }).click();
  await expect(page.getByText("Ponte frente a la tablet · eres el siguiente")).toBeVisible();
  expect(b.requests).toBe(2);
});

test("photo_taken_on_tablet_advances_phone", async ({ page }) => {
  // el celular no alcanza a ver el turno `taken`, pero el evento de la cancha con su código lo avisa
  const b = await open(page);
  await tabletOption(page).click();
  await expect(page.getByText("Ponte frente a la tablet · eres el siguiente")).toBeVisible();
  // el evento de otro jugador no mueve a este celular
  b.events.push({ seq: 1, kind: "photo_taken", court_id: COURT, player_code: "US-ZZZZ", alias: "Otra", at: new Date().toISOString() });
  await page.waitForTimeout(3500);
  await expect(page.getByTestId("lab-result")).toHaveCount(0);
  b.events.push({ seq: 2, kind: "photo_taken", court_id: COURT, player_code: CODE, alias: "Sofi", at: new Date().toISOString() });
  await expect(page.getByTestId("lab-result")).toHaveText("tablet", { timeout: 15_000 });
});
