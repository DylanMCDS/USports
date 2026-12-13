import { defineConfig } from "@playwright/test";

// PW_PORT permite correr varias suites en paralelo (un puerto por worktree).
const port = Number(process.env.PW_PORT ?? 3000);

export default defineConfig({
  // Varias escenas WebGL compiten por CPU con las cámaras simuladas en Chromium.
  workers: 2,
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    // El servidor local solo recibe valores ficticios. Las suites interceptan
    // Supabase en el navegador y las rutas privadas deben rechazar al anónimo.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-test",
      SUPABASE_SERVICE_ROLE_KEY: "local-test",
    },
    command: `npx next dev -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.PW_PORT,
    timeout: 120_000,
  },
});
