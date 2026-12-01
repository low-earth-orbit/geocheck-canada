import { defineConfig } from "@playwright/test";

// Browser smoke tests against the static export. Run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  use: { baseURL: "http://localhost:4319", channel: process.env.PW_CHANNEL || undefined },
  webServer: { command: "node scripts/serve-out.mjs", url: "http://localhost:4319", reuseExistingServer: false },
});
