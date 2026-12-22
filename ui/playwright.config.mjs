import { defineConfig } from "@playwright/test";

// The engines behind the two apps: Chromium in Android's WebView, WebKit in iOS's.
export default defineConfig({
  testDir: "test",
  testMatch: "*.spec.mjs",
  fullyParallel: true,
  timeout: 15000,
  forbidOnly: !!process.env.CI,
  use: { viewport: { width: 390, height: 844 } },
  projects: [
    { name: "android-engine", use: { browserName: "chromium" } },
    { name: "ios-engine", use: { browserName: "webkit" } },
  ],
});
