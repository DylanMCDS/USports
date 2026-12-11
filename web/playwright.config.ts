import { defineConfig } from "@playwright/test";

// PW_PORT permite correr varias suites en paralelo (un puerto por worktree).
const port = Number(process.env.PW_PORT ?? 3000);

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npx next dev -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.PW_PORT,
    timeout: 120_000,
  },
});
