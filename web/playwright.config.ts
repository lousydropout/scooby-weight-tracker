import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4281";
export default defineConfig({
  testDir: "./e2e",
  // The local API creates a new mock table before each test.
  workers: 1,
  forbidOnly: !!process.env.CI,
  timeout: 30000,
  reporter: "list",
  use: {
    baseURL,
    timezoneId: "America/Los_Angeles",
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
  webServer: {
    command:
      'npm run build:e2e && "' +
      (process.env.PYTHON || "python3") +
      '" -B e2e/server.py',
    url: baseURL + "/__test/ready",
    timeout: 60000,
    reuseExistingServer: false,
  },
});
