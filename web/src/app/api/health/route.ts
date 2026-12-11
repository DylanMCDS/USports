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
  return Response.json({
    ok: true,
    service: "web",
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local",
    env: process.env.VERCEL_ENV || "development",
    checks,
  });
}
