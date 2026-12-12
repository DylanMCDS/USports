const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ANTHROPIC_API_KEY",
  "WORKER_URL",
  "WORKER_TOKEN",
  "NEXT_PUBLIC_SITE_URL",
] as const;

export const dynamic = "force-dynamic";

export function GET() {
  // Solo booleanos: nunca se devuelven valores.
  const checks = Object.fromEntries(
    REQUIRED.map((name) => [name, Boolean(process.env[name])]),
  );
  const e = process.env;
  // Producción vive en Render (render.yaml); Vercel ya no se usa, pero se reconoce por si acaso.
  const platform = e.RENDER ? "render" : e.VERCEL ? "vercel" : "local";
  const env =
    platform === "render"
      ? e.IS_PULL_REQUEST === "true" ? "preview" : "production"
      : e.VERCEL_ENV || "development";
  return Response.json({
    ok: true,
    service: "web",
    platform,
    commit: (e.RENDER_GIT_COMMIT || e.VERCEL_GIT_COMMIT_SHA)?.slice(0, 7) || "local",
    env,
    checks,
  });
}
