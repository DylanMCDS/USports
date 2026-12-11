import { test, expect } from "@playwright/test";

test("health_route_returns_ok", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, service: "web" });
});
