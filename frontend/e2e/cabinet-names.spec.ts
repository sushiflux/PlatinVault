import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { SEEN_INTRO, settingsStub } from './helpers'
import { NAME_AUDIT } from './name-audit'
import type { NameReport } from './name-audit'

// Trophy cabinet: the COMPLETE game name is always readable (user rule 2026-12-13). On the plaque and in the detail panel a name is never
// cut (no ellipsis, line clamp or clipping), a word is never split or hyphenated, and a long word makes the text smaller instead; lines
// break only between words. The plaque keeps its size whatever the name. Measured in a real browser at a phone and a wide viewport, in all
// five shelf sizes, both designs and both themes. Nothing here talks to a backend: every /api and /hubs request is stubbed.

type Design = 'light' | 'classic'
type Theme = 'light' | 'dark'
const LOOKS: { design: Design; theme: Theme }[] = [
  { design: 'light', theme: 'light' },
  { design: 'light', theme: 'dark' },
  { design: 'classic', theme: 'light' },
  { design: 'classic', theme: 'dark' },
]

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'wide', width: 1920, height: 1080 },
]

const NAMES = [
  'Final Fantasy Resonance',
  'FINAL FANTASY VII REBIRTH',
  'Warhammer 40,000: Space Marine 2',
  "Hellblade: Senua's Sacrifice",
  'Ratchet & Clank: Rift Apart',
  'Superkalifragilistischexpialigetisch',
  'Celeste',
  'The Legend of Zelda: Breath of the Wild - Master Edition',
]

const GAMES = NAMES.map((name, i) => ({
  appId: 4000 + i,
  name,
  coverUrl: null,
  heroBannerUrl: null,
  existingSlug: null,
  trophiesTotal: 40,
  platinumAt: `2026-11-${String(20 - i).padStart(2, '0')}T21:34:00+00:00`,
  firstUnlockAt: '2026-10-01T12:00:00+00:00',
  daysToPlatinum: 15,
  playtimeHours: 83.2,
  rarestName: null,
  rarestIconUrl: null,
  rarestPercent: null,
  averageRarityPercent: null,
}))

async function stubBackend(page: Page, settings: Record<string, unknown>): Promise<void> {
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/settings') return route.fulfill({ json: settings })
    if (url.pathname === '/api/showcase') return route.fulfill({ json: { games: GAMES, totalTrophies: 320, totalPlaytimeHours: 640 } })
    // Everything is already presented: no landing animation moves the plaques while they are measured
    if (url.pathname === '/api/showcase/presented') return route.fulfill({ json: { initialized: true, appIds: GAMES.map((g) => g.appId), gameIds: [] } })
    if (url.pathname === '/api/live/status') return route.fulfill({ json: { runningGameName: null } })
    if (url.pathname.startsWith('/api/live/events')) return route.fulfill({ json: { instanceId: 'e2e', events: [], lastId: 0 } })
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
}

async function openCabinet(browser: Browser, look: { design: Design; theme: Theme }, viewport: { width: number; height: number }, size: number) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  await page.addInitScript(SEEN_INTRO)
  await page.addInitScript(
    ([design, theme, shelfSize]) => {
      localStorage.setItem('pv_ui_language_v1', 'de')
      localStorage.setItem('pv_ui_design_v1', design)
      localStorage.setItem('companion_vault_theme_v2', theme)
      // Only the first start: the test changes the size later and a reload must keep it
      if (localStorage.getItem('pv_cabinet_size') === null) localStorage.setItem('pv_cabinet_size', shelfSize)
    },
    [look.design, look.theme, String(size)] as const
  )
  await stubBackend(page, settingsStub({ uiDesign: look.design }))
  await page.goto('/?cabinet=1', { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.locator('.pv-cab-plaque-name').first().waitFor()
  // The doors open on their own: the wall is usable (no longer inert) when the plaques stand still
  await expect(page.locator('.pv-cab-scroll')).not.toHaveAttribute('inert', /.*/, { timeout: 15_000 })
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  return { context, page }
}

const PLAQUE_NAME = '.pv-cab-slot .pv-cab-plaque-name'

for (const look of LOOKS) {
  for (const viewport of VIEWPORTS) {
    test.describe(`cabinet names, ${viewport.name}, ${look.design} / ${look.theme}`, () => {
      test('every plaque shows its complete name: no cut, no split or hyphenated word, same plaque size', async ({ browser }) => {
        // Five shelf sizes, each a fresh page load against a cold dev server shared by four workers
        test.setTimeout(180_000)
        const { context, page } = await openCabinet(browser, look, viewport, 1)
        for (const size of [0, 1, 2, 3, 4]) {
          await page.evaluate((value) => localStorage.setItem('pv_cabinet_size', String(value)), size)
          await page.reload({ waitUntil: 'domcontentloaded' })
          await page.locator(PLAQUE_NAME).first().waitFor()
          await expect(page.locator('.pv-cab-scroll')).not.toHaveAttribute('inert', /.*/, { timeout: 15_000 })
          await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))))
          await expect(page.locator('.pv-cab')).toHaveAttribute('data-size', String(size))
          const reports = (await page.evaluate(NAME_AUDIT, { selector: PLAQUE_NAME, names: NAMES, plaqueSelector: '.pv-cab-plaque', limitHeight: true })) as NameReport[]
          expect(reports.map((r) => r.name).sort(), `size ${size}: every name is on a plaque`).toEqual([...NAMES].sort())
          for (const report of reports) expect(report.problems, `size ${size}: ${report.name}`).toEqual([])
          // Only the absurd single word may hit the size floor, and only on the smallest plates
          const atFloor = reports.filter((r) => r.atFloor).map((r) => r.name)
          if (atFloor.length > 0) expect(size, 'a name at the size floor on a bigger plate').toBeLessThanOrEqual(1)
          expect(atFloor.filter((n) => n !== 'Superkalifragilistischexpialigetisch'), `size ${size}: names at the size floor`).toEqual([])
          // Rigid layout: the name does not change the size of its plaque
          // (up to a fraction of a pixel: the grid rounds its columns)
          const widths = reports.map((r) => r.plaque?.w ?? 0)
          const heights = reports.map((r) => r.plaque?.h ?? 0)
          expect(Math.max(...widths) - Math.min(...widths), `size ${size}: plaque widths ${widths.join(', ')}`).toBeLessThan(0.3)
          expect(Math.max(...heights) - Math.min(...heights), `size ${size}: plaque heights ${heights.join(', ')}`).toBeLessThan(0.3)
          // Report how small the text had to get (informational; the rule is only that it is whole)
          const real = reports.filter((r) => r.name !== 'Superkalifragilistischexpialigetisch')
          const worst = real.reduce((a, b) => (b.fontPx < a.fontPx ? b : a))
          console.log(`[fit] ${viewport.name} ${look.design}/${look.theme} size ${size}: smallest real name ${worst.fontPx.toFixed(2)} px of ${worst.baseFontPx.toFixed(2)} (scale ${worst.scale}) "${worst.name}"`)
        }
        await context.close()
      })

      test('the detail panel shows the complete name too', async ({ browser }) => {
        const { context, page } = await openCabinet(browser, look, viewport, 1)
        for (const name of NAMES) {
          // A click from script: the slot may sit outside the visible part of the scrolling wall
          await page.locator('.pv-cab-slot', { hasText: name }).first().evaluate((el) => (el as HTMLElement).click())
          await expect(page.locator('.pv-cab-info h3')).toHaveText(name)
          await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
          const reports = (await page.evaluate(NAME_AUDIT, { selector: '.pv-cab-info h3', names: [name], plaqueSelector: null, limitHeight: false })) as NameReport[]
          expect(reports, name).toHaveLength(1)
          expect(reports[0]?.problems, name).toEqual([])
        }
        await context.close()
      })
    })
  }
}

// Review pictures (only when the runner mounts a folder, see run-e2e.ps1 -Shots): the cabinet with the long names
test('review pictures of the cabinet with long names', async ({ browser }) => {
  const dir = process.env.PV_E2E_SHOTS
  test.skip(!dir, 'no picture folder mounted')
  const tag = process.env.PV_E2E_SHOT_TAG ?? 'shot'
  for (const look of [LOOKS[1], LOOKS[2]]) {
    for (const viewport of VIEWPORTS) {
      for (const size of [0, 1, 2]) {
        const { context, page } = await openCabinet(browser, look, viewport, size)
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${dir}/${tag}-${look.design}-${look.theme}-${viewport.name}-size${size}.png` })
        if (size === 1) {
          await page.locator('.pv-cab-slot', { hasText: 'Final Fantasy Resonance' }).first().click({ force: true })
          await page.waitForTimeout(700)
          await page.screenshot({ path: `${dir}/${tag}-${look.design}-${look.theme}-${viewport.name}-size${size}-panel.png` })
        }
        await context.close()
      }
    }
  }
})
