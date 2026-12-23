import { defineConfig, devices } from '@playwright/test'

// Needs the backend running (see the README). Starts the frontend itself.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    // Locally, use the browser Windows already has. CI installs Chromium.
    channel: process.env.CI || process.platform !== 'win32' ? undefined : 'msedge'
  },
  webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: !process.env.CI }
})
