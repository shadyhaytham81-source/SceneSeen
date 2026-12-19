import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "e2e", fullyParallel: false, workers: 1, retries: 0, timeout: 240_000, expect: { timeout: 20_000 }, reporter: [["list"]],
  use: { actionTimeout: 15_000, baseURL: "http://localhost:3010", screenshot: "only-on-failure", trace: "off", ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
});
