import { defineConfig } from "@playwright/test";

// CS-017 · Grabación del recorrido sobre producción. Se corre desde web/: `npm run`-less, ver record.sh.
export default defineConfig({
  testDir: ".",
  testMatch: /record\.spec\.ts/,
  workers: 1,
  reporter: "list",
  timeout: 30 * 60_000,
  use: {
    channel: process.env.E2E_CHANNEL ?? "chrome", // el video de ejemplo es H.264: Chrome, no el Chromium de pruebas
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
});
