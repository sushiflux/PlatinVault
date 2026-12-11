import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { BROKEN_ICON, OK_ICON, SEEN_INTRO, boxOf, settingsStub, stubIcons, trophy } from './helpers'
import type { Box } from './helpers'

// Achievement popups (card and full screen) with an icon that loads and with one that fails: a failing icon address shows the tier
// glyph in the icon's own place and size - never the browser's broken-image symbol, and nothing around it moves.
// Two pages: the overlay page of the Windows program (/overlay, fed by window.chrome.webview messages) and the main app (fed by the
// animation queue, which the live hub feeds in production). Nothing here talks to a backend: every /api and /hubs request is stubbed.

type Mode = 'card' | 'fullscreen'
const MODES: Mode[] = ['card', 'fullscreen']
const ICON_SELECTOR: Record<Mode, string> = { card: '.pv-popup-icon', fullscreen: '.pv-fsa-icon' }
const ROOT_SELECTOR: Record<Mode, string> = { card: '.pv-popup-card', fullscreen: '.pv-fsa-icon >> xpath=ancestor::div[contains(@class,"inset-0")][1]' }

const SETTINGS = settingsStub()

// Layout shifts the browser reports (no user input involved) for the popup or anything inside it: the sum must stay 0 while a popup
// comes up and its icon fails. Shifts of the page behind it (e.g. the dashboard header settling) are not the popup's and are ignored.
const CLS_PROBE = () => {
  const w = window as unknown as { __cls: number }
  w.__cls = 0
  const inPopup = (node: Node | null) => {
    const el = node instanceof Element ? node : (node?.parentElement ?? null)
    return !!el && (!!el.closest('.pv-popup-card, .pv-fsa-icon') || !!el.querySelector('.pv-popup-card, .pv-fsa-icon'))
  }
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] }[]) {
      if (!entry.hadRecentInput && entry.sources.some((source) => inPopup(source.node))) w.__cls += entry.value
    }
  }).observe({ type: 'layout-shift', buffered: true })
}

// window.chrome.webview as the Windows program provides it: the page listens, the test sends
const WEBVIEW_STUB = () => {
  const listeners = new Set<(event: { data: unknown }) => void>()
  const w = window as unknown as { chrome: unknown; __pvSend: (data: unknown) => void; __pvPosted: unknown[] }
  w.__pvPosted = []
  w.chrome = {
    webview: {
      postMessage: (message: unknown) => w.__pvPosted.push(message),
      addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: { data: unknown }) => void) => listeners.delete(listener),
    },
  }
  w.__pvSend = (data) => listeners.forEach((listener) => listener({ data }))
}

async function stubBackend(page: Page, settings: Record<string, unknown> = SETTINGS): Promise<void> {
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/settings') return route.fulfill({ json: settings })
    if (url.pathname === '/api/live/status') return route.fulfill({ json: { runningGameName: null } })
    if (url.pathname.startsWith('/api/live/events')) return route.fulfill({ json: { instanceId: 'e2e', events: [], lastId: 0 } })
    // Anything else: an empty list; the pages under test do not depend on it
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
  await stubIcons(page)
}

/** The page is quiet (fonts loaded, two frames painted) and the layout-shift counter starts at 0: only what the popup causes is counted. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))))
  await page.evaluate(() => {
    ;(window as unknown as { __cls: number }).__cls = 0
  })
}

async function openOverlay(browser: Browser, lang: 'de' | 'en' = 'de') {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.addInitScript(WEBVIEW_STUB)
  await page.addInitScript(CLS_PROBE)
  await stubBackend(page)
  await page.goto('/overlay')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pvPosted: unknown[] }).__pvPosted.length)).toBeGreaterThan(0)
  const show = async (mode: Mode, iconUrl: string) => {
    await settle(page)
    return page.evaluate(
      ([position, achievement, language]) =>
        (window as unknown as { __pvSend: (d: unknown) => void }).__pvSend({
          pvOverlay: { kind: 'achievement', achievement, gameName: 'Testspiel', position, seconds: 10, language },
        }),
      [mode === 'card' ? 'top-right' : 'fullscreen', trophy(iconUrl), lang] as const
    )
  }
  return { context, page, show }
}

async function openApp(browser: Browser, lang: 'de' | 'en' = 'de') {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.addInitScript(CLS_PROBE)
  await page.addInitScript(SEEN_INTRO)
  await page.addInitScript((l) => localStorage.setItem('pv_ui_language_v1', l), lang)
  await stubBackend(page, { ...SETTINGS, uiLanguage: lang })
  await page.goto('/')
  // The dev server serves the module under its source address: the same instance the app uses. A string, so the test runner leaves the import alone.
  const show = async (mode: Mode, iconUrl: string) => {
    await settle(page)
    return page.evaluate(
      `import('/src/utils/animationQueue.ts').then((q) => q.animationQueue.enqueueAchievement(${JSON.stringify(trophy(iconUrl))}, { position: '${mode === 'card' ? 'top-right' : 'fullscreen'}', seconds: 10 }))`
    )
  }
  return { context, page, show }
}

const PAGES = { overlay: openOverlay, app: openApp } as const

/** The icon box once the entry animation has settled (same box on three reads in a row). */
async function settledIcon(page: Page, mode: Mode): Promise<Box> {
  let last: Box | null = null
  let same = 0
  await expect
    .poll(async () => {
      const box = await boxOf(page, ICON_SELECTOR[mode])
      if (box && last && box.x === last.x && box.y === last.y && box.width === last.width && box.height === last.height) same++
      else same = 0
      last = box
      return same
    })
    .toBeGreaterThanOrEqual(3)
  return last as unknown as Box
}

for (const [pageName, open] of Object.entries(PAGES)) {
  for (const mode of MODES) {
    test.describe(`${pageName}: ${mode} popup icon`, () => {
      test('a failing icon shows the tier glyph at the size and place of the icon, no broken image, no layout shift', async ({ browser }) => {
        const good = await open(browser)
        const bad = await open(browser)

        await good.show(mode, OK_ICON)
        await expect(good.page.locator(`img${ICON_SELECTOR[mode]}`)).toBeVisible()
        await expect.poll(() => good.page.locator(`img${ICON_SELECTOR[mode]}`).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(64)
        const goodBox = await settledIcon(good.page, mode)
        const goodRoot = await boxOf(good.page, mode === 'card' ? '.pv-popup-card' : ICON_SELECTOR[mode])

        await bad.show(mode, BROKEN_ICON)
        await expect(bad.page.locator(`.pv-trophy-glyph${ICON_SELECTOR[mode]}`)).toBeVisible()
        const badBox = await settledIcon(bad.page, mode)
        const badRoot = await boxOf(bad.page, mode === 'card' ? '.pv-popup-card' : ICON_SELECTOR[mode])

        // No broken-image symbol: the failed address is gone from the page, and every image in the popup really has pixels
        await expect(bad.page.locator(`img[src="${BROKEN_ICON}"]`)).toHaveCount(0)
        const emptyImages = await bad.page.evaluate(() =>
          [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth === 0).length
        )
        expect(emptyImages).toBe(0)
        // The glyph is drawn: a tier cup inside the panel
        await expect(bad.page.locator(`.pv-trophy-glyph${ICON_SELECTOR[mode]} svg`).first()).toBeVisible()

        // Nothing moves: icon and card keep their size and place
        expect(badBox.width).toBe(goodBox.width)
        expect(badBox.height).toBe(goodBox.height)
        expect(badBox.x).toBe(goodBox.x)
        expect(badBox.y).toBe(goodBox.y)
        expect(badRoot).toEqual(goodRoot)

        for (const p of [good, bad]) {
          const cls = await p.page.evaluate(() => (window as unknown as { __cls: number }).__cls)
          expect(cls).toBe(0)
          await p.context.close()
        }
      })

      test('a trophy without an icon address shows the same glyph', async ({ browser }) => {
        const { context, page, show } = await open(browser)
        await show(mode, '')
        await expect(page.locator(`.pv-trophy-glyph${ICON_SELECTOR[mode]}`)).toBeVisible()
        await expect(page.locator(`img${ICON_SELECTOR[mode]}`)).toHaveCount(0)
        await context.close()
      })

      test('the failure belongs to one address: the next trophy with a working icon shows its picture again', async ({ browser }) => {
        const { context, page, show } = await open(browser)
        await show(mode, BROKEN_ICON)
        await expect(page.locator(`.pv-trophy-glyph${ICON_SELECTOR[mode]}`)).toBeVisible()
        await show(mode, OK_ICON)
        // Queued behind the first popup: it is shown when the first one ends; the shown icon is the working one
        await expect(page.locator(`img${ICON_SELECTOR[mode]}`)).toBeVisible({ timeout: 25_000 })
        await context.close()
      })
    })
  }
}

test.describe('language of the popup', () => {
  for (const lang of ['de', 'en'] as const) {
    test(`overlay popup speaks ${lang}`, async ({ browser }) => {
      const { context, page, show } = await openOverlay(browser, lang)
      await show('card', OK_ICON)
      await expect(page.locator('.pv-popup-kicker')).toHaveText(lang === 'de' ? 'Gold-Trophäe' : 'Gold trophy')
      await context.close()
    })
  }
})

test.describe('exit animation (motion 15 marks exiting elements inert)', () => {
  test('a full-screen popup that is being dismissed does not block the page, and leaves the DOM', async ({ browser }) => {
    const { context, page, show } = await openApp(browser)
    await show('fullscreen', OK_ICON)
    await expect(page.locator('.pv-fsa-icon')).toBeVisible()
    await page.keyboard.press('Escape')
    // While it fades out it must not take clicks; Playwright's click waits for the target to receive the event and would fail on an overlay
    await page.getByRole('link', { name: 'Über PlatinVault' }).click({ timeout: 5_000, trial: true })
    await expect(page.locator('.pv-fsa-icon')).toHaveCount(0)
    await context.close()
  })

  test('a card popup that is being dismissed leaves the DOM and does not cover the page', async ({ browser }) => {
    const { context, page, show } = await openApp(browser)
    await show('card', OK_ICON)
    await expect(page.locator('.pv-popup-card')).toBeVisible()
    await page.evaluate(`import('/src/utils/animationQueue.ts').then((q) => q.animationQueue.dismissAchievement())`)
    await expect(page.locator('.pv-popup-card')).toHaveCount(0, { timeout: 5_000 })
    await context.close()
  })
})
