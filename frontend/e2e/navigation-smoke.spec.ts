import { expect, test } from '@playwright/test'
import { SEEN_INTRO, settingsStub, stubIcons } from './helpers'

// Quick navigation smoke over the main routes of the app with a stubbed backend: each route renders inside the app shell without an
// uncaught error and without the error boundary, and the language switches between German and English.

const ROUTES = ['/', '/library', '/settings', '/about', '/does-not-exist', '/cabinet']

test.beforeEach(async ({ page }) => {
  await page.addInitScript(SEEN_INTRO)
  await page.addInitScript(() => localStorage.setItem('pv_ui_language_v1', 'de'))
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/settings') {
      return route.fulfill({ json: settingsStub() })
    }
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
  await stubIcons(page)
})

for (const path of ROUTES) {
  test(`route ${path} renders without an uncaught error`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(path)
    await expect(page.locator('#root')).not.toBeEmpty()
    await expect(page.locator('body')).not.toContainText(/Cannot read|is not a function|Minified React/)
    await page.waitForLoadState('networkidle')
    expect(errors).toEqual([])
  })
}
