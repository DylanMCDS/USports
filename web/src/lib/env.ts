export type EnvName =
  | "SUPABASE_URL"
  | "SUPABASE_ANON_KEY"
  | "SUPABASE_SERVICE_ROLE_KEY"
  | "ANTHROPIC_API_KEY"
  | "WORKER_URL";

/** Lee una variable requerida en el momento de usarla; falla con un mensaje claro. */
export function requireEnv(name: EnvName): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Falta la variable de entorno ${name}. Defínela en web/.env.local (ver web/.env.example).`,
    );
  }
  return value;
}

export const env = {
  supabaseUrl: () => requireEnv("SUPABASE_URL"),
  supabaseAnonKey: () => requireEnv("SUPABASE_ANON_KEY"),
  supabaseServiceRoleKey: () => requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
  anthropicApiKey: () => requireEnv("ANTHROPIC_API_KEY"),
  workerUrl: () => requireEnv("WORKER_URL"),
};
