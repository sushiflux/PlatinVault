import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { OK_ICON, SEEN_INTRO, gameApiAnswer, settingsStub, stubIcons, trophy } from './helpers'
import { NAME_AUDIT } from './name-audit'
import type { NameReport } from './name-audit'

// A GAME NAME is shown complete everywhere in the app (user rule 2026-12-13, "Ja, überall"): never cut (no ellipsis, line clamp, hidden
// overflow), a word is never split or hyphenated, lines break between words only, and a name that does not fit gets a smaller font. The
// places here: dashboard tiles and list rows (favourites and all games), the game page head, the navigation of the game page, the series
// timeline of the statistics, the results of the IGDB search of the add dialog. The frames keep their size whatever the name.
// Nothing here talks to a backend: every /api and /hubs request is stubbed.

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

// The same long names as cabinet-names.spec.ts
const NAMES = [
  'Final Fantasy Resonance',
  'FINAL FANTASY VII REBIRTH',
  'Warhammer 40,000: Space Marine 2',
  "Hellblade: Senua's Sacrifice",
  'Ratchet & Clank: Rift Apart',
  'Superkalifragilistischexpialigetisch',
  'Celeste',
  'The Legend of Zelda: Breath of the Wild – Master Edition',
]
// The absurd single word: it may reach the size floor (and then runs over its box instead of being cut)
const ABSURD = 'Superkalifragilistischexpialigetisch'

const summary = (i: number, name: string) => ({
  id: `id-${i}`,
  slug: `game-${i}`,
  title: name,
  subtitle: '',
  steamAppId: 4000 + i,
  coverUrl: '',
  heroBannerUrl: '',
  accentColor: 'emerald',
  estimatedHours: '',
  missablesInfo: '',
  difficultyInfo: '',
  genreTags: '',
  contentLanguage: 'de',
  steamGenres: ['Action', 'Rollenspiel'],
  totalCheckableItems: 0,
  checkedItemsCount: 0,
  progressPercent: 0,
  tabCount: 0,
  trophiesUnlocked: 10,
  trophiesTotal: 40,
  trophiesPercent: 25,
  platinumAt: null,
  trophiesCheckedAt: '2026-12-01T12:00:00Z',
  isFavorite: true,
  playtimeMinutes: 600,
  lastPlayedAt: '2026-12-01T12:00:00Z',
  metacriticScore: 88,
  reviewScoreDesc: 'Sehr positiv',
  reviewPercent: 91,
  releaseDate: '2024-03-01',
  completionHours: 40,
  igdbRating: null,
  igdbUserRating: null,
  updatedAt: '2026-12-01T12:00:00Z',
})

const owned = (i: number, name: string) => ({
  appId: 4000 + i,
  name,
  playtimeHours: 10,
  coverUrl: '',
  heroBannerUrl: '',
  headerImageUrl: '',
  alreadyInVault: true,
  existingSlug: i % 2 === 0 ? `game-${i}` : null,
  isFavorite: false,
  lastPlayedAt: '2026-12-01T12:00:00Z',
  trophiesUnlocked: 10,
  trophiesTotal: 40,
})

const hit = (i: number, name: string) => ({
  igdbId: 100 + i,
  name,
  releaseYear: 2024,
  firstReleaseAt: '2024-03-01T00:00:00Z',
  coverUrl: null,
  platforms: [],
  existing: [],
})

interface Ctx {
  /** The title of the game page (changed per name) */
  gameTitle: string
}

async function stubBackend(page: Page, settings: Record<string, unknown>, ctx: Ctx): Promise<void> {
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path === '/api/settings') return route.fulfill({ json: settings })
    if (path === '/api/games') return route.fulfill({ json: NAMES.map((n, i) => summary(i, n)) })
    if (path === '/api/steam/library/summary')
      return route.fulfill({ json: { libraryGameCount: NAMES.length, gamesWithAchievements: NAMES.length, trophiesUnlocked: 80, trophiesTotal: 320, perfectGames: 0, scanning: false, scanDone: 8, scanTotal: 8, manualGameCount: 0 } })
    if (path === '/api/steam/library') return route.fulfill({ json: { resolvedSteamId: '1', totalGames: NAMES.length, games: NAMES.map((n, i) => owned(i, n)) } })
    if (path === '/api/igdb/search') return route.fulfill({ json: { results: NAMES.map((n, i) => hit(i, n)) } })
    if (path === '/api/live/status') return route.fulfill({ json: { runningGameName: null } })
    if (path.startsWith('/api/live/events')) return route.fulfill({ json: { instanceId: 'e2e', events: [], lastId: 0 } })
    const answer = gameApiAnswer(path) as Record<string, unknown> | null
    if (answer) {
      if (path === '/api/games/game-2') return route.fulfill({ json: { ...answer, title: ctx.gameTitle } })
      if (path === '/api/games/game-2/series') {
        const series = answer as { games: Record<string, unknown>[] }
        // The names of the series are the long ones; the current game carries the name under test
        const games = NAMES.slice(0, 5).map((name, i) => ({ ...series.games[i % 2], igdbId: i + 1, name: i === 2 ? ctx.gameTitle : name, isCurrent: i === 2, slug: i === 2 ? 'game-2' : `series-${i}` }))
        return route.fulfill({ json: { ...series, games } })
      }
      return route.fulfill({ json: answer })
    }
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
}

async function openPage(
  page: Page,
  look: { design: Design; theme: Theme },
  path: string,
  options: { density?: number; ctx?: Ctx; settings?: Record<string, unknown> } = {}
): Promise<void> {
  await page.addInitScript(SEEN_INTRO)
  await page.addInitScript(
    ([design, theme, density]) => {
      localStorage.setItem('pv_ui_language_v1', 'de')
      localStorage.setItem('pv_ui_design_v1', design)
      localStorage.setItem('companion_vault_theme_v2', theme)
      // Only the first start: the test changes the size later and a reload must keep it
      if (density !== '' && localStorage.getItem('pv_dashboard_density') === null) localStorage.setItem('pv_dashboard_density', density)
    },
    [look.design, look.theme, options.density === undefined ? '' : String(options.density)] as const
  )
  await stubBackend(page, settingsStub({ uiDesign: look.design, hasTwitchKey: true, ...options.settings }), options.ctx ?? { gameTitle: NAMES[0] ?? '' })
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await settled(page)
}

async function settled(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))))
}

interface Place {
  /** Name of the place in messages */
  place: string
  selector: string
  frame: string | null
  limitHeight: boolean
}

/** Audits one place and returns its reports; every problem fails the test with the place and the name in the message. */
async function audit(page: Page, place: Place, names: string[], label: string): Promise<NameReport[]> {
  const reports = (await page.evaluate(NAME_AUDIT, { selector: place.selector, names, plaqueSelector: place.frame, limitHeight: place.limitHeight })) as NameReport[]
  for (const report of reports) expect(report.problems, `${label} ${place.place}: ${report.name}`).toEqual([])
  return reports
}

/** The frames keep their size whatever the name (a fraction of a pixel: the grids round their columns). */
function expectSameFrames(reports: NameReport[], label: string, axis: 'w' | 'h' | 'both' = 'both'): void {
  const sizes = reports.map((r) => r.plaque).filter((p): p is { w: number; h: number } => p !== null)
  if (sizes.length === 0) return
  const widths = sizes.map((s) => s.w)
  const heights = sizes.map((s) => s.h)
  if (axis !== 'h') expect(Math.max(...widths) - Math.min(...widths), `${label}: frame widths ${widths.join(', ')}`).toBeLessThan(0.6)
  // The last row of a list has no bottom hairline: one pixel less is not the name
  const tolerance = axis === 'h' ? 1.1 : 0.6
  if (axis !== 'w') expect(Math.max(...heights) - Math.min(...heights), `${label}: frame heights ${heights.join(', ')}`).toBeLessThan(tolerance)
}

function expectAllNames(reports: NameReport[], label: string): void {
  expect(reports.map((r) => r.name).sort(), `${label}: every name is shown`).toEqual([...NAMES].sort())
}

const TILE: Place = { place: 'tile', selector: '.pv-tile .pv-tile-title', frame: '.pv-tile', limitHeight: true }
const ROW: Place = { place: 'list row', selector: '.pv-dl-row .pv-dl-name', frame: '.pv-dl-row', limitHeight: true }

for (const look of LOOKS) {
  for (const viewport of VIEWPORTS) {
    test.describe(`game names, ${viewport.name}, ${look.design} / ${look.theme}`, () => {
      test.use({ viewport: { width: viewport.width, height: viewport.height } })

      for (const [route, label] of [['/', 'favourites'], ['/library', 'all games']] as const) {
        test(`dashboard ${label}: tiles and list rows show the complete name, frames keep their size`, async ({ page }) => {
          // Five sizes of the dashboard, each a fresh page load against a cold dev server shared by four workers
          test.setTimeout(180_000)
          await openPage(page, look, route, { density: 4 })
          for (const density of [4, 3, 2, 1, 0]) {
            await page.evaluate((value) => localStorage.setItem('pv_dashboard_density', String(value)), density)
            await page.reload({ waitUntil: 'domcontentloaded' })
            await page.locator(density >= 2 ? '.pv-tile-title' : '.pv-dl-name').first().waitFor()
            await settled(page)
            const where = `${viewport.name} ${look.design}/${look.theme} ${label} size ${density}`
            const reports = await audit(page, density >= 2 ? TILE : ROW, NAMES, where)
            expectAllNames(reports, where)
            // Rigid layout: the name does not change the size of its tile or row (cards of one row stretch to the tallest, so heights are equal)
            expectSameFrames(reports, where, density >= 2 ? 'both' : 'h')
            // Only the absurd single word may reach the floor
            expect(reports.filter((r) => r.atFloor && r.name !== ABSURD).map((r) => r.name), `${where}: names at the size floor`).toEqual([])
            const real = reports.filter((r) => r.name !== ABSURD)
            const worst = real.reduce((a, b) => (b.scale < a.scale ? b : a))
            console.log(`[fit] ${where}: smallest real name scale ${worst.scale} (${worst.fontPx.toFixed(1)} of ${worst.baseFontPx.toFixed(1)} px) "${worst.name}"`)
          }
        })
      }

      test('game page: head title and navigation show the complete name, the series timeline too', async ({ page }) => {
        test.setTimeout(180_000)
        const ctx: Ctx = { gameTitle: NAMES[0] ?? '' }
        await openPage(page, look, '/games/game-2?tab=stats', { ctx })
        const phone = viewport.width < 768
        const tops: number[] = []
        for (const name of NAMES) {
          ctx.gameTitle = name
          await page.reload({ waitUntil: 'domcontentloaded' })
          await expect(page.locator('.pv-game-titles .pv-page-title')).toHaveText(name)
          await settled(page)
          const where = `${viewport.name} ${look.design}/${look.theme}`
          const head = await audit(page, { place: 'game head', selector: '.pv-game-titles .pv-page-title', frame: '.pv-game-head', limitHeight: false }, [name], where)
          expect(head, `${where}: head`).toHaveLength(1)
          // The navigation: on the phone it is a drawer that opens from the menu button
          if (phone) await page.getByRole('button', { name: 'Navigation öffnen' }).click()
          await expect(page.locator('.pv-snav-game-title')).toHaveText(name)
          await page.waitForTimeout(phone ? 350 : 50)
          const nav = await audit(page, { place: 'navigation', selector: '.pv-snav-game-title', frame: '.pv-snav-top', limitHeight: true }, [name], where)
          expect(nav, `${where}: navigation`).toHaveLength(1)
          tops.push(nav[0]?.plaque?.h ?? 0)
          // The series timeline of the statistics: the whole row of names, 140 px wide tiles
          await page.locator('.pv-viz-tile').first().waitFor()
          const series = await audit(page, { place: 'series tile', selector: '.pv-viz-tile .pv-fit', frame: '.pv-viz-tile', limitHeight: true }, [...NAMES], where)
          expect(series.length, `${where}: series names`).toBeGreaterThan(0)
          expectSameFrames(series, `${where} series tiles`, 'h')
        }
        // Rigid layout: the top of the navigation keeps its height whatever the name
        expect(Math.max(...tops) - Math.min(...tops), `navigation top heights ${tops.join(', ')}`).toBeLessThan(0.6)
      })

      test('add dialog: the IGDB results show the complete name', async ({ page }) => {
        await openPage(page, look, '/?dialog=addgame')
        await page.locator('.pv-igdb input').fill('zelda')
        await page.locator('.pv-igdb-hit').first().waitFor()
        await settled(page)
        const where = `${viewport.name} ${look.design}/${look.theme}`
        const reports = await audit(page, { place: 'IGDB result', selector: '.pv-igdb-hit-name', frame: '.pv-igdb-hit', limitHeight: false }, NAMES, where)
        expectAllNames(reports, where)
        // The picked game shows its name as the heading of the facts
        await page.locator('.pv-igdb-hit', { hasText: NAMES[7] }).click()
        await page.locator('.pv-igdb-picked-name').waitFor()
        await settled(page)
        const picked = await audit(page, { place: 'IGDB picked', selector: '.pv-igdb-picked-name', frame: '.pv-igdb-picked', limitHeight: false }, NAMES, where)
        expect(picked, `${where}: picked`).toHaveLength(1)
      })

      test('full-screen pop-up: the game name line shows the complete name, the stage keeps its layout', async ({ page }) => {
        test.setTimeout(120_000)
        await openPage(page, look, '/', { settings: { popupPosition: 'fullscreen' } })
        await stubIcons(page)
        const where = `${viewport.name} ${look.design}/${look.theme} pop-up`
        const trophies: number[] = []
        for (const name of NAMES) {
          await showFullscreen(page, name)
          const reports = await audit(page, { place: 'full-screen pop-up', selector: '[data-fullscreen-achievement] .pv-fsa-game', frame: '[data-fullscreen-achievement]', limitHeight: true }, [name], where)
          expect(reports, `${where}: ${name}`).toHaveLength(1)
          expect(reports[0]?.lineCount ?? 0, `${where}: ${name} lines`).toBeLessThanOrEqual(3)
          // The name never changes the size of the trophy (the countdown ring sits around it)
          trophies.push((await page.locator('[data-fullscreen-achievement] [data-popup-countdown]').boundingBox())?.width ?? 0)
          await page.keyboard.press('Escape')
          await expect(page.locator('[data-fullscreen-achievement]')).toHaveCount(0)
        }
        expect(Math.max(...trophies) - Math.min(...trophies), `ring widths ${trophies.join(', ')}`).toBeLessThan(0.6)
      })
    })
  }
}

/** Shows the full-screen pop-up of a trophy of that game and waits until its text is built up and fitted. */
async function showFullscreen(page: Page, gameName: string): Promise<void> {
  // A string: the dynamic import must reach the browser untouched
  await page.evaluate(
    `import('/src/utils/animationQueue.ts').then((q) => q.animationQueue.enqueueAchievement(${JSON.stringify(trophy(OK_ICON))}, { seconds: 30, gameName: ${JSON.stringify(gameName)} }))`
  )
  await page.locator('[data-fullscreen-achievement] .pv-fsa-game').waitFor()
  await page.waitForTimeout(1700)
  await settled(page)
}

// Review pictures of the full-screen pop-up with the longest name (only with a mounted folder)
test('review pictures of the full-screen pop-up game name', async ({ browser }) => {
  const dir = process.env.PV_E2E_SHOTS
  test.skip(!dir, 'no picture folder mounted')
  test.setTimeout(120_000)
  for (const [tag, viewport] of [['1280x720', { width: 1280, height: 720 }], ['390x844', { width: 390, height: 844 }]] as const) {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    await openPage(page, { design: 'light', theme: 'dark' }, '/', { settings: { popupPosition: 'fullscreen' } })
    await stubIcons(page)
    await showFullscreen(page, 'The Legend of Zelda: Breath of the Wild – Master Edition')
    await page.screenshot({ path: `${dir}/popup-${tag}.png`, animations: 'allow' })
    await context.close()
  }
})

// Review pictures (only when the runner mounts a folder, see run-e2e.ps1 -Shots): tiles, list, navigation and pins with the long names
test('review pictures of the game names', async ({ browser }) => {
  const dir = process.env.PV_E2E_SHOTS
  test.skip(!dir, 'no picture folder mounted')
  test.setTimeout(300_000)
  const tag = process.env.PV_E2E_SHOT_TAG ?? 'shot'
  for (const look of [LOOKS[0], LOOKS[3]]) {
    if (!look) continue
    for (const viewport of VIEWPORTS) {
      const base = `${dir}/${tag}-${look.design}-${look.theme}-${viewport.name}`
      for (const [density, name] of [[4, 'grid-large'], [2, 'grid-small'], [1, 'list-covers'], [0, 'list-text']] as const) {
        const context = await browser.newContext({ viewport })
        const page = await context.newPage()
        await openPage(page, look, '/', { density })
        const grid = page.locator(density >= 2 ? '.pv-tiles' : '.pv-dl').first()
        await grid.waitFor()
        await page.waitForTimeout(500)
        await grid.screenshot({ path: `${base}-${name}.png` })
        await context.close()
      }
      const context = await browser.newContext({ viewport })
      const page = await context.newPage()
      const ctx: Ctx = { gameTitle: 'The Legend of Zelda: Breath of the Wild – Master Edition' }
      await openPage(page, look, '/games/game-2?tab=stats', { ctx })
      await page.waitForTimeout(600)
      if (viewport.width < 768) {
        await page.getByRole('button', { name: 'Navigation öffnen' }).click()
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${base}-game-nav.png` })
      } else {
        await page.locator('.pv-snav').screenshot({ path: `${base}-game-nav.png` })
      }
      await page.goto('/games/game-2?tab=stats', { waitUntil: 'domcontentloaded' })
      await page.locator('.pv-viz-series').first().waitFor()
      await page.waitForTimeout(500)
      await page.locator('.pv-viz-series').first().screenshot({ path: `${base}-series.png` })
      await page.locator('.pv-game-head').first().screenshot({ path: `${base}-game-head.png` })
      await page.goto('/games/game-2', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(800)
      const pins = page.locator('.pv-gpins, [data-testid="pin-card"]').first()
      if (await pins.count()) await pins.screenshot({ path: `${base}-pins.png` })
      await context.close()
    }
  }
})
