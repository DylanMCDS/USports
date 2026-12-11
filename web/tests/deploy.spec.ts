import { expect, test } from "@playwright/test";

// Con DEPLOY_URL corre contra el despliegue; si no, contra el servidor local.
const base = process.env.DEPLOY_URL?.replace(/\/$/, "");
const url = (path: string) => (base ? `${base}${path}` : path);

const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ANTHROPIC_API_KEY",
  "WORKER_URL",
  "WORKER_TOKEN",
  "NEXT_PUBLIC_SITE_URL",
];

test("health_reports_commit_and_env_checks", async ({ request }) => {
  const res = await request.get(url("/api/health"));
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(typeof body.commit).toBe("string");
  expect(body.commit.length).toBeGreaterThan(0);
  expect(["production", "preview", "development"]).toContain(body.env);
  for (const name of REQUIRED) {
    expect(typeof body.checks[name]).toBe("boolean");
  }
  // Nunca valores: todo lo de checks es booleano.
  expect(Object.values(body.checks).every((v) => typeof v === "boolean")).toBe(true);
});

test("landing_loads_without_console_errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.goto(url("/"));
  expect(res?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  expect(errors).toEqual([]);
});

test("security_headers_present", async ({ request }) => {
  const res = await request.get(url("/"));
  const h = res.headers();
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["permissions-policy"]).toContain("camera=(self)");
});
