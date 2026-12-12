import { test, expect } from "@playwright/test";

test("health_route_returns_ok", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, service: "web" });
});

test("health_reports_platform", async ({ request }) => {
  const res = await request.get("/api/health");
  const body = await res.json();
  expect(["render", "vercel", "local"]).toContain(body.platform);
});
