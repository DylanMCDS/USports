// Las variables NEXT_PUBLIC_ deben leerse con acceso literal (process.env.NEXT_PUBLIC_X)
// para que Next las incruste en el bundle del navegador (Vercel incluido).
const publicValues = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
} as const;

export type PublicEnvName = keyof typeof publicValues;
export type ServerEnvName =
  | "SUPABASE_SERVICE_ROLE_KEY"
  | "ANTHROPIC_API_KEY"
  | "WORKER_URL"
  | "WORKER_TOKEN";
export type EnvName = PublicEnvName | ServerEnvName;

/** Lee una variable requerida en el momento de usarla; falla con un mensaje claro. */
export function requireEnv(name: EnvName): string {
  const value =
    name in publicValues
      ? publicValues[name as PublicEnvName]
      : process.env[name];
  if (!value) {
    throw new Error(
      `Falta la variable de entorno ${name}. Defínela en web/.env.local (ver web/.env.example) y en Vercel.`,
    );
  }
  return value;
}

export const env = {
  supabaseUrl: () => requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  siteUrl: () => publicValues.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  // Solo servidor: nunca importar estas en componentes cliente.
  supabaseServiceRoleKey: () => requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
  anthropicApiKey: () => requireEnv("ANTHROPIC_API_KEY"),
  workerUrl: () => requireEnv("WORKER_URL"),
  workerToken: () => requireEnv("WORKER_TOKEN"),
};
