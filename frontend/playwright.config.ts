// Screen checks: the built app in a real browser, on a phone and a desktop, at night and by day.
// They need the backend on :8000 (BACKEND_URL to change it) and only ever read from it.
//   npm run build && npm run e2e            compare against the saved pictures
//   npm run e2e -- --update-snapshots       save new pictures after a deliberate change
import { defineConfig, devices } from "@playwright/test";

const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };
const phone = { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./node_modules/.tmp/e2e-results",
  snapshotPathTemplate: "e2e/screenshots/{projectName}/{arg}{ext}",
  fullyParallel: false,
  workers: 2,
  // A retried pass is still reported, as "flaky".
  retries: process.env.CI ? 1 : 0,
  // Generous: one backend request (rival suggestions) can take half a minute.
  timeout: 150_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" } },
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173", locale: "en-GB", timezoneId: "UTC" },
  projects: [
    { name: "desktop-night", use: { ...desktop, colorScheme: "dark" } },
    { name: "desktop-day", use: { ...desktop, colorScheme: "light" } },
    { name: "phone-night", use: { ...phone, colorScheme: "dark" } },
    { name: "phone-day", use: { ...phone, colorScheme: "light" } },
  ],
  webServer: { command: "npx vite preview --port 4173 --strictPort", url: "http://localhost:4173", reuseExistingServer: false },
});
