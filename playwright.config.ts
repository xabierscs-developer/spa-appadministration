import { defineConfig } from "@playwright/test";

const MOCK_PORT = Number(process.env.E2E_MOCK_PORT ?? 8183);
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 5183);
// E2E_BASE_URL: prueba una SPA ya servida (p. ej. la imagen Docker) con el mock levantado aparte en E2E_MOCK_PORT.
const EXTERNAL = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: EXTERNAL ?? `http://127.0.0.1:${APP_PORT}`,
    browserName: "chromium",
    channel: process.env.PW_CHANNEL || undefined,
    locale: "es-ES",
    trace: "retain-on-failure",
  },
  webServer: EXTERNAL ? undefined : [
    {
      command: "node tests/mock-server/server.mjs",
      url: `http://127.0.0.1:${MOCK_PORT}/__mock/state`,
      env: { PORT: String(MOCK_PORT), MOCK_HEARTBEAT_MS: "2000" },
      reuseExistingServer: false,
      timeout: 15_000,
    },
    {
      command: `npm run dev -- --port ${APP_PORT} --strictPort`,
      url: `http://127.0.0.1:${APP_PORT}`,
      env: { API_TARGET: `http://127.0.0.1:${MOCK_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
});

