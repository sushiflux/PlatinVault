import { chromium } from '@playwright/test'

// Warms the throwaway Vite dev server before the parallel workers start: the first page load makes Vite optimise its dependencies and
// transform the module graph (and may reload the page once). With four workers doing that at the same time on a busy machine the first
// tests could wait for minutes; here ONE browser does it first. Backend calls are answered empty, nothing is checked.
export default async function globalSetup(): Promise<void> {
  const base = process.env.PV_E2E_BASE ?? 'http://host.docker.internal:5235'
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.route((url) => url.pathname.startsWith('/api/') || url.pathname.startsWith('/hubs/'), (route) => route.fulfill({ status: 404, json: {} }))
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 240_000 })
    await page.waitForLoadState('networkidle', { timeout: 120_000 }).catch(() => undefined)
    // The cabinet and the game page bring modules of their own
    await page.goto(`${base}/?cabinet=1`, { waitUntil: 'load', timeout: 240_000 })
    await page.waitForLoadState('networkidle', { timeout: 120_000 }).catch(() => undefined)
  } finally {
    await browser.close()
  }
}
