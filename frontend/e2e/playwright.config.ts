import { defineConfig } from '@playwright/test'

// The standing browser suite. It runs against a throwaway Vite dev server (own port, see run-e2e.ps1) whose backend calls are all
// answered by the tests themselves (page.route): no real backend, no real data, nothing is ever sent to the dev backends.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PV_E2E_BASE ?? 'http://host.docker.internal:5235',
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
