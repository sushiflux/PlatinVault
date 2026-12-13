import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { OK_ICON, SEEN_INTRO, gameApiAnswer, settingsStub, stubIcons, trophy } from './helpers'

// Every accent line and selection line of the app sits FLUSH on the edge of its element and runs its FULL length, right into
// the rounded corners and over the 1 px frame: no free gap on either side (rule "Accents are thin straight lines ... never floating
// inset or stopping short", skill ui-regeln). Measured in a real browser, in both designs ("light" = Minimal, "classic") and both themes.
// The same holds for the progress bars (user decision 2026-12-13, "randlos"): each runs from the left to the right edge of the tile, card or
// column it belongs to, square ends, and the ones on a card lie on its bottom edge. Nothing here talks to a backend: every /api and /hubs
// request is stubbed.

type Design = 'light' | 'classic'
type Theme = 'light' | 'dark'
const LOOKS: { design: Design; theme: Theme }[] = [
  { design: 'light', theme: 'light' },
  { design: 'light', theme: 'dark' },
  { design: 'classic', theme: 'light' },
  { design: 'classic', theme: 'dark' },
]

// Sub-pixel tolerance: layout positions are fractional, the browser snaps them to device pixels
const EPS = 0.51

const GAME = (n: number, patch: Record<string, unknown>) => ({
  id: `id-${n}`,
  slug: `game-${n}`,
  title: `Game ${n}`,
  subtitle: '',
  steamAppId: 1000 + n,
  coverUrl: '',
  heroBannerUrl: '',
  accentColor: 'emerald',
  estimatedHours: '',
  missablesInfo: '',
  difficultyInfo: '',
  genreTags: '',
  contentLanguage: 'de',
  steamGenres: [],
  totalCheckableItems: 0,
  checkedItemsCount: 0,
  progressPercent: 0,
  tabCount: 0,
  trophiesUnlocked: 0,
  trophiesTotal: 0,
  trophiesPercent: 0,
  platinumAt: null,
  trophiesCheckedAt: '2026-11-01T10:00:00Z',
  isFavorite: true,
  playtimeMinutes: null,
  lastPlayedAt: null,
  metacriticScore: null,
  reviewScoreDesc: null,
  reviewPercent: null,
  releaseDate: null,
  completionHours: null,
  igdbRating: null,
  igdbUserRating: null,
  updatedAt: '2026-11-01T10:00:00Z',
  ...patch,
})

const GAMES = [
  GAME(1, { title: 'Alpha', trophiesUnlocked: 10, trophiesTotal: 10, trophiesPercent: 100, playtimeMinutes: 600 }),
  GAME(2, { title: 'Bravo', trophiesUnlocked: 3, trophiesTotal: 12, trophiesPercent: 25 }),
]

async function stubBackend(page: Page, settings: Record<string, unknown>): Promise<void> {
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/settings') return route.fulfill({ json: settings })
    if (url.pathname === '/api/games') return route.fulfill({ json: GAMES })
    if (url.pathname === '/api/live/status') return route.fulfill({ json: { runningGameName: null } })
    if (url.pathname.startsWith('/api/live/events')) return route.fulfill({ json: { instanceId: 'e2e', events: [], lastId: 0 } })
    // The game page, its trophies, pins, statistics and the Steam library: the pages that carry progress bars
    const answer = gameApiAnswer(url.pathname)
    if (answer !== null) return route.fulfill({ json: answer })
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
  await stubIcons(page)
}

async function openApp(
  browser: Browser,
  look: { design: Design; theme: Theme },
  path = '/',
  intro = false,
  viewport = { width: 1280, height: 800 },
  storage: Record<string, string> = {}
) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  // intro: the first start of a browser, so the intro tour (with its example popup card) is on top of the page
  if (!intro) await page.addInitScript(SEEN_INTRO)
  await page.addInitScript((entries) => Object.entries(entries).forEach(([key, value]) => localStorage.setItem(key, value)), storage)
  await page.addInitScript(
    ([design, theme]) => {
      localStorage.setItem('pv_ui_language_v1', 'de')
      localStorage.setItem('pv_ui_design_v1', design)
      localStorage.setItem('companion_vault_theme_v2', theme)
    },
    [look.design, look.theme] as const
  )
  await stubBackend(page, settingsStub({ uiDesign: look.design }))
  await page.goto(path)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return { context, page }
}

async function show(page: Page, mode: 'card' | 'fullscreen', tier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum' = 'Gold'): Promise<void> {
  await page.evaluate(
    `import('/src/utils/animationQueue.ts').then((q) => q.animationQueue.enqueueAchievement(${JSON.stringify(trophy(OK_ICON, { rarityTier: tier }))}, { position: '${mode === 'card' ? 'top-right' : 'fullscreen'}', seconds: 10 }))`
  )
}

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * The popup's boxes (after the entry animation has settled): the host, the countdown ring (the span and the circle it draws), the trophy it is centred on, the
 * cover icon beside it and every ancestor of the ring that clips what is drawn in it. The ring's own animation is pinned to its very start (full ring).
 */
const MEASURE_POPUP = (root: string) => {
  const rect = (el: Element): Rect => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  const host = document.querySelector(root)
  const ring = host?.querySelector<HTMLElement>('[data-popup-countdown]')
  const arc = host?.querySelector<SVGCircleElement>('[data-popup-countdown-arc]')
  if (!host || !ring || !arc) return null
  for (const animation of arc.getAnimations()) {
    animation.pause()
    animation.currentTime = 0
  }
  const trophy = ring.parentElement!
  const icon = host.querySelector('.pv-popup-icon')
  const clips: Rect[] = []
  for (let el = ring.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el)
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') clips.push(rect(el))
  }
  const edge = host.querySelector('.pv-popup-edge')
  let tier: Rect | null = null
  if (edge) {
    const before = getComputedStyle(edge, '::before')
    if (before.content !== 'none') {
      const e = edge.getBoundingClientRect()
      tier = {
        left: e.left + parseFloat(before.left),
        top: e.top + parseFloat(before.top),
        right: e.left + parseFloat(before.left) + parseFloat(before.width),
        bottom: e.top + parseFloat(before.top) + parseFloat(before.height),
      }
    }
  }
  const arcStyle = getComputedStyle(arc)
  return {
    host: rect(host),
    ring: rect(ring),
    trophy: rect(trophy),
    icon: icon ? rect(icon) : null,
    clips,
    tier,
    edgeChildren: edge ? edge.children.length : 0,
    // The countdown parts: one ring, no bar of the old time line anywhere in the document
    rings: document.querySelectorAll('[data-popup-countdown]').length,
    oldBars: document.querySelectorAll('[data-popup-countdown-bar], .pv-countdown-bar').length,
    strokeWidth: parseFloat(arcStyle.strokeWidth),
    // Geometry of the arc in its own units (1 unit = 1 px): the outer diameter is the circle plus one stroke width
    circleDiameter: arc.getBBox().width,
    dashOffset: parseFloat(arcStyle.strokeDashoffset),
    arcOpacity: arcStyle.opacity,
  }
}

async function settledPopup(page: Page, root: string) {
  let last = ''
  let same = 0
  await expect
    .poll(async () => {
      const m = await page.evaluate(MEASURE_POPUP, root)
      const key = JSON.stringify(m ? [m.host, m.trophy] : null)
      same = m && key === last ? same + 1 : 0
      last = key
      return same
    }, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(3)
  return page.evaluate(MEASURE_POPUP, root)
}

type Measured = NonNullable<Awaited<ReturnType<typeof settledPopup>>>

const centre = (r: Rect) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 })
const inside = (inner: Rect, outer: Rect, tolerance = EPS) =>
  inner.left >= outer.left - tolerance && inner.right <= outer.right + tolerance && inner.top >= outer.top - tolerance && inner.bottom <= outer.bottom + tolerance

/** What every countdown ring must be: one ring, centred on its trophy, drawn at full length at the start, nothing cut off, no bar left. */
function expectRing(m: Measured, label: string) {
  expect(m.rings, `${label}: exactly one countdown`).toBe(1)
  expect(m.oldBars, `${label}: no time bar left`).toBe(0)
  const c = centre(m.ring)
  const t = centre(m.trophy)
  expect(Math.abs(c.x - t.x), `${label}: ring centred on the trophy (x)`).toBeLessThan(EPS)
  expect(Math.abs(c.y - t.y), `${label}: ring centred on the trophy (y)`).toBeLessThan(EPS)
  const diameter = m.ring.right - m.ring.left
  expect(Math.abs(m.ring.bottom - m.ring.top - diameter), `${label}: the ring is round`).toBeLessThan(EPS)
  // The drawn circle plus its stroke is exactly the ring's box, and nothing of it is clipped by any ancestor
  expect(Math.abs(m.circleDiameter + m.strokeWidth - diameter), `${label}: circle + stroke fill the ring box`).toBeLessThan(EPS)
  for (const clip of m.clips) expect(inside(m.ring, clip), `${label}: the ring is not clipped by an ancestor`).toBe(true)
  // Pinned at the start of its run the arc is the whole ring
  expect(m.dashOffset, `${label}: full at the start`).toBe(0)
}

for (const look of LOOKS) {
  const name = `${look.design} / ${look.theme}`

  test.describe(`popup card ring and lines (${name})`, () => {
    for (const tier of ['Gold', 'Platinum', 'Silver', 'Bronze'] as const) {
      test(`${tier}: the countdown ring is centred on the trophy, 68 px / 5 px, with air to the frame, the tier line and the icon${look.design === 'light' ? '; tier line spans the card top to bottom' : ''}`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look)
        await show(page, 'card', tier)
        await expect(page.locator('.pv-popup-card')).toBeVisible()
        const m = await settledPopup(page, '.pv-popup-card')
        expect(m).not.toBeNull()
        const { host, ring, icon, tier: tierLine } = m!
        expectRing(m!, 'card')
        expect(Math.abs(ring.right - ring.left - 68)).toBeLessThan(EPS)
        expect(m!.strokeWidth).toBe(5)
        // Inside the card with room all round: the left side clears the 3 px tier line (and the frame), top and bottom clear the frame
        expect(ring.left - host.left, 'room to the left edge').toBeGreaterThanOrEqual(10)
        expect(ring.top - host.top, 'room above').toBeGreaterThanOrEqual(10)
        expect(host.bottom - ring.bottom, 'room below').toBeGreaterThanOrEqual(10)
        // Not cramped against the cover icon beside it: about as much air as on the other side
        expect(icon).not.toBeNull()
        const gapIcon = icon!.left - ring.right
        const gapEdge = ring.left - (host.left + 3)
        expect(gapIcon, 'air between ring and cover icon').toBeGreaterThanOrEqual(10)
        expect(Math.abs(gapIcon - gapEdge), 'air left and right of the ring is about equal').toBeLessThan(3)
        // The edge layer only has the tier line to carry now (Minimal); in Classic it is empty
        expect(m!.edgeChildren).toBe(0)
        if (look.design === 'light') {
          // The tier line: on the outer left edge, over the full height (it is clipped by the card's own corners)
          expect(tierLine).not.toBeNull()
          expect(Math.abs(tierLine!.left - host.left)).toBeLessThan(EPS)
          expect(Math.abs(tierLine!.top - host.top)).toBeLessThan(EPS)
          expect(Math.abs(tierLine!.bottom - host.bottom)).toBeLessThan(EPS)
        } else {
          expect(tierLine).toBeNull()
        }
        await context.close()
      })
    }

    test('the card keeps its size and every box in it while the ring is drawn', async ({ browser }) => {
      const { context, page } = await openApp(browser, look)
      await show(page, 'card')
      const before = await settledPopup(page, '.pv-popup-card')
      // 420 px wide (or the window minus 56 px), with a 1 px frame
      expect(before!.host.right - before!.host.left).toBeCloseTo(420, 0)
      // The ring is out of the flow: take it out and nothing else moves or changes size
      const boxes = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.pv-popup-card, .pv-popup-card *')]
            .filter((el) => !el.closest('[data-popup-countdown]'))
            .map((el) => {
              const r = el.getBoundingClientRect()
              return [Math.round(r.left * 10), Math.round(r.top * 10), Math.round(r.width * 10), Math.round(r.height * 10)]
            })
        )
      const withRing = await boxes()
      await page.evaluate(() => document.querySelector('[data-popup-countdown]')!.remove())
      expect(await boxes()).toEqual(withRing)
      await context.close()
    })
  })

  test.describe(`full-screen popup ring (${name})`, () => {
    for (const view of [
      { label: '1280x800', width: 1280, height: 800 },
      { label: '1920x1080', width: 1920, height: 1080 },
      { label: 'phone portrait 390x844', width: 390, height: 844 },
      { label: 'phone landscape 800x360', width: 800, height: 360 },
    ]) {
      test(`${view.label}: the ring is centred on the big trophy, 26 % wider than it, whole inside the window, and no bar lies on the bottom edge`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look, '/', false, { width: view.width, height: view.height })
        await show(page, 'fullscreen')
        await expect(page.locator('[data-fullscreen-achievement]')).toBeVisible()
        const m = await settledPopup(page, '[data-fullscreen-achievement]')
        expect(m).not.toBeNull()
        expectRing(m!, 'full screen')
        const { host, ring, trophy } = m!
        expect(Math.abs(host.left)).toBeLessThan(EPS)
        expect(Math.abs(host.right - view.width)).toBeLessThan(EPS)
        const trophyWidth = trophy.right - trophy.left
        expect(Math.abs(ring.right - ring.left - trophyWidth * 1.26), 'ring is 126 % of the trophy width').toBeLessThan(EPS)
        // Stroke: 0.9 vh between 4 and 12 px
        expect(Math.abs(m!.strokeWidth - Math.min(12, Math.max(4, view.height * 0.009)))).toBeLessThan(0.05)
        // The whole ring is inside the window (nothing cut off) and nothing lies along the bottom edge any more
        expect(ring.left).toBeGreaterThanOrEqual(0)
        expect(ring.top).toBeGreaterThanOrEqual(0)
        expect(ring.right).toBeLessThanOrEqual(view.width)
        expect(ring.bottom).toBeLessThanOrEqual(view.height)
        expect(m!.rings).toBe(1)
        await context.close()
      })
    }
  })
}

test.describe('overlay page popup ring', () => {
  for (const position of ['top-right', 'fullscreen'] as const) {
    test(`${position}: the popup of the in-game overlay has the same ring and no time bar`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const page = await context.newPage()
      await page.addInitScript(() => {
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
      })
      await stubBackend(page, settingsStub())
      await page.goto('/overlay')
      await expect.poll(() => page.evaluate(() => (window as unknown as { __pvPosted: unknown[] }).__pvPosted.length)).toBeGreaterThan(0)
      await page.evaluate(
        ([achievement, where]) =>
          (window as unknown as { __pvSend: (d: unknown) => void }).__pvSend({
            pvOverlay: { kind: 'achievement', achievement, gameName: 'Testspiel', position: where, seconds: 10, language: 'de' },
          }),
        [trophy(OK_ICON), position] as const
      )
      const root = position === 'fullscreen' ? '[data-fullscreen-achievement]' : '.pv-popup-card'
      await expect(page.locator(root)).toBeVisible()
      const m = await settledPopup(page, root)
      expectRing(m!, `overlay ${position}`)
      if (position === 'top-right') {
        expect(Math.abs(m!.ring.right - m!.ring.left - 68)).toBeLessThan(EPS)
        expect(m!.tier).not.toBeNull()
        expect(Math.abs(m!.tier!.top - m!.host.top)).toBeLessThan(EPS)
        expect(Math.abs(m!.tier!.bottom - m!.host.bottom)).toBeLessThan(EPS)
      }
      await context.close()
    })
  }
})

// ---------------------------------------------------------------------------------------------------------------------------------
// The sweep: on the main pages, every line drawn by an absolutely positioned ::before / ::after (a thin bar: one side at most 4 px, the
// other longer than 8 px, so list dashes and dots are left out) must run the full length of the element that carries it, and a line
// along the bottom or left edge must lie on that edge. A line that was moved in by a few pixels, or stops before the corners, fails.

interface SweepFinding {
  host: string
  pseudo: string
  problem: string
}

const SWEEP = () => {
  const findings: { host: string; pseudo: string; problem: string }[] = []
  const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`
  const num = (v: string) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0)
  let checked = 0
  for (const host of document.querySelectorAll('*')) {
    for (const pseudo of ['::before', '::after'] as const) {
      const cs = getComputedStyle(host, pseudo)
      if (cs.content === 'none' || cs.content === 'normal' || cs.position !== 'absolute') continue
      const hs = getComputedStyle(host)
      if (hs.display === 'none' || hs.visibility === 'hidden') continue
      const w = num(cs.width)
      const h = num(cs.height)
      const vertical = w <= 4 && h > 8
      const horizontal = h <= 4 && w > 8
      if (!vertical && !horizontal) continue
      // Only lines that are drawn: a filled background colour (not a transparent hit area or a focus ring)
      if (cs.backgroundColor === 'rgba(0, 0, 0, 0)' || cs.backgroundColor === 'transparent') continue
      if (cs.opacity === '0' || cs.display === 'none') continue
      const box = { w: (host as HTMLElement).offsetWidth, h: (host as HTMLElement).offsetHeight }
      const bl = num(hs.borderLeftWidth)
      const bt = num(hs.borderTopWidth)
      const left = bl + num(cs.left)
      const top = bt + num(cs.top)
      const right = left + w
      const bottom = top + h
      checked++
      const at = `${describe(host)} ${pseudo}`
      const fail = (problem: string) => findings.push({ host: describe(host), pseudo, problem: `${problem} [${at}; line ${left.toFixed(1)},${top.toFixed(1)} ${w.toFixed(1)}x${h.toFixed(1)} in ${box.w}x${box.h}]` })
      if (vertical) {
        if (top > 0.5) fail(`vertical line starts ${top.toFixed(1)} px below the top edge`)
        if (box.h - bottom > 0.5) fail(`vertical line stops ${(box.h - bottom).toFixed(1)} px above the bottom edge`)
      } else {
        if (left > 0.5) fail(`horizontal line starts ${left.toFixed(1)} px right of the left edge`)
        if (box.w - right > 0.5) fail(`horizontal line stops ${(box.w - right).toFixed(1)} px before the right edge`)
      }
    }
  }
  return { findings, checked }
}

const PAGES: { name: string; path: string; intro?: boolean }[] = [
  { name: 'overview', path: '/' },
  { name: 'intro tour', path: '/', intro: true },
  { name: 'trophy cabinet', path: '/?cabinet=1' },
  { name: 'all games', path: '/library' },
  { name: 'settings: live', path: '/settings?tab=live' },
  { name: 'settings: steam', path: '/settings?tab=steam' },
  { name: 'settings: ai', path: '/settings?tab=ki' },
  { name: 'settings: bridge', path: '/settings?tab=bridge' },
  { name: 'settings: system', path: '/settings?tab=system' },
  { name: 'about', path: '/about' },
]

for (const look of [LOOKS[0], LOOKS[1]]) {
  test.describe(`edge lines on the main pages (${look.design} / ${look.theme})`, () => {
    for (const { name, path, intro } of PAGES) {
      test(`${name}: every accent, selection and divider line is flush and full length`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look, path, intro)
        await page.waitForLoadState('networkidle')
        const { findings } = (await page.evaluate(SWEEP)) as { findings: SweepFinding[]; checked: number }
        expect(findings.map((f) => f.problem)).toEqual([])
        await context.close()
      })
    }
  })
}

test.describe('the active entries carry their line flush', () => {
  test('navigation entry, segment and tab: the line lies on the element edge over its full length', async ({ browser }) => {
    const { context, page } = await openApp(browser, LOOKS[0], '/settings?tab=live')
    await page.waitForLoadState('networkidle')
    const lines = await page.evaluate(() => {
      const out: { kind: string; gap: number[] }[] = []
      const read = (el: Element, pseudo: '::before' | '::after') => {
        const cs = getComputedStyle(el, pseudo)
        const hs = getComputedStyle(el)
        const w = (el as HTMLElement).offsetWidth
        const h = (el as HTMLElement).offsetHeight
        const left = parseFloat(hs.borderLeftWidth) + parseFloat(cs.left)
        const top = parseFloat(hs.borderTopWidth) + parseFloat(cs.top)
        return { content: cs.content, left, top, right: left + parseFloat(cs.width), bottom: top + parseFloat(cs.height), w, h }
      }
      for (const el of document.querySelectorAll('.pv-ni[aria-current="page"], .pv-ni[data-active="true"]')) {
        const r = read(el, '::before')
        if (r.content !== 'none') out.push({ kind: 'navigation entry (left line)', gap: [r.left, r.top, r.h - r.bottom] })
      }
      for (const el of document.querySelectorAll('.pv-segmented > button[aria-pressed="true"], .pv-segmented > button[aria-selected="true"], .pv-segmented > button[aria-checked="true"]')) {
        const r = read(el, '::after')
        if (r.content !== 'none') out.push({ kind: 'segment (bottom line)', gap: [r.left, r.w - r.right, r.h - r.bottom] })
      }
      return out
    })
    expect(lines.length).toBeGreaterThan(0)
    // A gap of 0 is flush; a line may reach 1 px (plus rounding) past its element (over the frame, where the parent clips it), never stop short
    for (const line of lines) {
      for (const g of line.gap) {
        expect(g, `${line.kind} stops short`).toBeLessThan(EPS)
        expect(g, `${line.kind} reaches far beyond its element`).toBeGreaterThan(-1.6)
      }
    }
    await context.close()
  })
})

// ---------------------------------------------------------------------------------------------------------------------------------
// Progress bars (user decision 2026-12-13): every bar runs edge to edge - flush to the left and right edge of the tile, card, cell or column
// it belongs to - and has square ends. The one exception: the bar of a game tile (overview, all games, the intro's example tile) is the
// standard bar inside the tile content, see "game tile bars" below. A bar on a card lies on the card's bottom edge. Measured against the border box of its host (the line
// reaches over the card's 1 px frame, the card clips it with its radius) or, for a bar between two hairlines, against the padding box.

interface BarPair {
  bar: Rect
  host: Rect
  outer: Rect | null
  border: { left: number; right: number; top: number; bottom: number }
  radii: string[]
}

interface BarCase {
  name: string
  path: string
  viewport?: { width: number; height: number }
  storage?: Record<string, string>
  intro?: boolean
  // The line itself, the element that carries it (closest ancestor) and, optionally, a further ancestor it must be flush with as well
  bar: string
  host: string
  outer?: string
  // 'padding': the host has a hairline on its side (a cell between two hairlines), the line stops at it
  inset?: 'border' | 'padding'
  // The line reaches this many px over the host's side (a row inside a list reaches over the list's 1 px frame; the list is `outer`)
  reach?: number
  // The line lies on the bottom edge of its host
  bottom?: boolean
  // How many lines the page has at least
  min: number
  // Something to do first (open a dialog, go to the next step) and to do while measuring (hover)
  act?: (page: Page) => Promise<void>
}

const MEASURE_BARS = ({ bar, host, outer }: { bar: string; host: string; outer: string | null }): BarPair[] => {
  const rect = (el: Element): Rect => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }
  const pairs: BarPair[] = []
  for (const el of document.querySelectorAll(bar)) {
    const box = rect(el)
    if (box.right - box.left <= 0) continue
    const hostEl = el.closest(host)
    if (!hostEl) continue
    const hs = getComputedStyle(hostEl)
    const outerEl = outer ? el.closest(outer) : null
    // The ends of the line: the bar itself and what it is made of (track and fill, or the fill span)
    const parts = el.classList.contains('pv-pbar') ? [el.querySelector('.progress-bar-track'), el.querySelector('.progress-bar-fill')] : [el, ...Array.from(el.children)]
    pairs.push({
      bar: box,
      host: rect(hostEl),
      outer: outerEl ? rect(outerEl) : null,
      border: { left: parseFloat(hs.borderLeftWidth), right: parseFloat(hs.borderRightWidth), top: parseFloat(hs.borderTopWidth), bottom: parseFloat(hs.borderBottomWidth) },
      radii: parts.filter((part): part is Element => part !== null).map((part) => getComputedStyle(part).borderRadius),
    })
  }
  return pairs
}

// Measure until two reads in a row agree (entry animations settled), at most ~5 s
async function settledBars(page: Page, selectors: { bar: string; host: string; outer: string | null }): Promise<BarPair[]> {
  let last = ''
  let pairs: BarPair[] = []
  for (let i = 0; i < 25; i++) {
    pairs = await page.evaluate(MEASURE_BARS, selectors)
    const key = JSON.stringify(pairs)
    if (pairs.length > 0 && key === last) return pairs
    last = key
    await page.waitForTimeout(200)
  }
  return pairs
}

const nextIntroStep = async (page: Page) => {
  await page.getByRole('button', { name: /Weiter/ }).first().click()
}

const BAR_CASES: BarCase[] = [
  { name: 'header figure of the overview', path: '/', bar: '.pv-dfig .pv-pbar', host: '.pv-dfig', inset: 'padding', min: 1 },
  { name: 'trophy progress of the game page', path: '/games/game-2?tab=live', bar: '.pv-gbar-track', host: '.pv-gbar', min: 1 },
  { name: 'pins column', path: '/games/game-2?tab=live', bar: '.pv-gpins .pv-pin-bar', host: '.pv-pin', outer: '.pv-gpins', bottom: true, min: 2 },
  { name: 'pins dock', path: '/games/game-2?tab=live', viewport: { width: 900, height: 1100 }, bar: '.pv-gdock .pv-pin-bar', host: '.pv-pin', bottom: true, min: 2 },
  { name: 'trophy list: rows', path: '/games/game-2?tab=live', storage: { pv_trophy_density: '0' }, bar: '.pv-arow-bar', host: '.pv-arow', outer: '.pv-alist', reach: 1, bottom: true, min: 2 },
  { name: 'trophy list: tiles', path: '/games/game-2?tab=live', storage: { pv_trophy_density: '1' }, bar: '.pv-tr-tile .pv-arow-bar', host: '.pv-tr-tile', bottom: true, min: 2 },
  { name: 'trophy list: compact cards', path: '/games/game-2?tab=live', storage: { pv_trophy_density: '2' }, bar: '.pv-tr .pv-pbar', host: '.pv-tr', bottom: true, min: 2 },
  { name: 'trophy list: large cards', path: '/games/game-2?tab=live', storage: { pv_trophy_density: '3' }, bar: '.pv-tr .pv-pbar', host: '.pv-tr', bottom: true, min: 2 },
  {
    name: 'detail dialog of a trophy',
    path: '/games/game-2?tab=live',
    storage: { pv_trophy_density: '1' },
    bar: '.pv-trophy-dialog .pv-pbar',
    host: '.pv-trophy-dialog',
    bottom: true,
    min: 1,
    act: async (page) => {
      await page.locator('.pv-tr-tile').nth(1).click()
      await expect(page.locator('.pv-trophy-dialog')).toBeVisible()
    },
  },
  { name: 'statistics: progress figure', path: '/games/game-2?tab=stats', bar: '.pv-fig .pv-pbar', host: '.pv-fig', min: 1 },
  { name: 'statistics: tier meters', path: '/games/game-2?tab=stats', bar: '.pv-viz-meter', host: '.pv-viz-card', min: 3 },
  { name: 'statistics: games of the series', path: '/games/game-2?tab=stats', bar: '.pv-viz-mini', host: '.pv-viz-tile', min: 2 },
  { name: 'intro tour, step 1: progress card', path: '/', intro: true, bar: '.pv-pbar', host: '.pv-bar-host', bottom: true, min: 1 },
]

for (const look of LOOKS) {
  test.describe(`progress bars run edge to edge (${look.design} / ${look.theme})`, () => {
    for (const c of BAR_CASES) {
      test(`${c.name}: flush to the left and right${c.bottom ? ' and on the bottom edge' : ''}, square ends`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look, c.path, c.intro ?? false, c.viewport, c.storage)
        if (!c.intro) await page.waitForLoadState('networkidle')
        if (c.act) await c.act(page)
        const pairs = await settledBars(page, { bar: c.bar, host: c.host, outer: c.outer ?? null })
        expect(pairs.length, `no bar found for ${c.bar}`).toBeGreaterThanOrEqual(c.min)
        for (const { bar, host, outer, border, radii } of pairs) {
          const hostLeft = host.left + (c.inset === 'padding' ? border.left : 0) - (c.reach ?? 0)
          const hostRight = host.right - (c.inset === 'padding' ? border.right : 0) + (c.reach ?? 0)
          expect(Math.abs(bar.left - hostLeft), 'left end of the bar').toBeLessThan(EPS)
          expect(Math.abs(bar.right - hostRight), 'right end of the bar').toBeLessThan(EPS)
          if (c.bottom) expect(Math.abs(bar.bottom - host.bottom), 'bar on the bottom edge').toBeLessThan(EPS)
          if (outer) {
            expect(Math.abs(bar.left - outer.left), 'left end against the outer frame').toBeLessThan(EPS)
            expect(Math.abs(bar.right - outer.right), 'right end against the outer frame').toBeLessThan(EPS)
          }
          // Square ends: no part of the line is rounded
          expect(radii.filter((r) => r !== '0px' && r !== ''), 'rounded ends').toEqual([])
        }
        await context.close()
      })
    }

  })
}

// Game tile bars (user decision 2026-12-13, replaces the edge-to-edge bar of the same day): the bar of a game tile is the standard bar
// inside the padded tile content, under the figures - not on the tile's edge. At 100 % the gold line carries the platinum medal, which
// overhangs the line's right end. Classic keeps its rounded ends.
interface TileBarCase {
  name: string
  path: string
  host: string
  intro?: boolean
  act?: (page: Page) => Promise<void>
}

const TILE_BAR_CASES: TileBarCase[] = [
  { name: 'game tiles of the overview', path: '/', host: '.pv-tile' },
  { name: 'game tiles of all games', path: '/library', host: '.pv-tile' },
  { name: 'game tile under the pointer', path: '/', host: '.pv-tile', act: (page) => page.locator('.pv-tile').nth(1).hover() },
  { name: 'intro tour, step 2: example tile', path: '/', host: '[class*="max-w-[16.5rem]"]', intro: true, act: nextIntroStep },
]

for (const look of LOOKS) {
  test.describe(`game tile bars sit inside the tile (${look.design} / ${look.theme})`, () => {
    for (const c of TILE_BAR_CASES) {
      test(`${c.name}: inset from the sides and the bottom edge`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look, c.path, c.intro ?? false)
        if (!c.intro) await page.waitForLoadState('networkidle')
        if (c.act) await c.act(page)
        const pairs = await settledBars(page, { bar: '.pv-pbar', host: c.host, outer: null })
        const tilePairs = c.intro ? pairs : pairs.filter((p) => p.host.right - p.host.left > 0)
        expect(tilePairs.length, 'no tile bar found').toBeGreaterThanOrEqual(1)
        for (const { bar, host, radii } of tilePairs) {
          // Inside the content padding (>= 8 px on both sides), clear of the bottom edge (the figures and the padding lie below/around)
          expect(bar.left - host.left, 'left gap to the tile edge').toBeGreaterThanOrEqual(8)
          expect(host.right - bar.right, 'right gap to the tile edge').toBeGreaterThanOrEqual(8)
          expect(host.bottom - bar.bottom, 'gap to the bottom edge').toBeGreaterThanOrEqual(4)
          if (look.design === 'classic') expect(radii.some((r) => r !== '0px' && r !== ''), 'classic ends are rounded').toBe(true)
        }
        await context.close()
      })
    }

    test('the gold line of a finished tile sits in the content and its medal overhangs the line end', async ({ browser }) => {
      const { context, page } = await openApp(browser, look, '/')
      await page.waitForLoadState('networkidle')
      const measure = () =>
        page.evaluate(() => {
          const rect = (el: Element) => {
            const r = el.getBoundingClientRect()
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
          }
          const tile = document.querySelector('.pv-tile[data-platin="true"]')
          const line = tile?.querySelector('.pv-plat-line')
          const gold = tile?.querySelector('.pv-plat-line-gold')
          const medal = tile?.querySelector('.pv-plat-medal')
          if (!tile || !line || !gold || !medal) return null
          return { tile: rect(tile), line: rect(line), medal: rect(medal), goldRadius: getComputedStyle(gold).borderRadius }
        })
      let m = await measure()
      expect(m).not.toBeNull()
      // Entry animations: measure again once the layout rests
      await page.waitForTimeout(600)
      m = await measure()
      const { tile, line, medal, goldRadius } = m!
      expect(line.left - tile.left).toBeGreaterThanOrEqual(8)
      expect(tile.right - line.right).toBeGreaterThanOrEqual(8)
      expect(tile.bottom - line.bottom).toBeGreaterThanOrEqual(4)
      if (look.design === 'classic') expect(goldRadius).not.toBe('0px')
      // The rosette is centred on the line's right end: half of it overhangs, and it is not cut by the tile
      expect(medal.right).toBeGreaterThan(line.right)
      expect(medal.left).toBeLessThan(line.right)
      expect(medal.right).toBeLessThanOrEqual(tile.right)
      expect(medal.bottom).toBeLessThanOrEqual(tile.bottom + EPS)
      // Review pictures (-Shots): a finished tile and a partial one
      const dir = process.env.PV_E2E_SHOTS
      if (dir) {
        const tag = process.env.PV_E2E_SHOT_TAG ?? 'shot'
        await page.locator('.pv-tile[data-platin="true"]').first().screenshot({ path: `${dir}/${tag}-tile-platinum-${look.design}-${look.theme}.png` })
        await page.locator('.pv-tile:not([data-platin="true"])').first().screenshot({ path: `${dir}/${tag}-tile-partial-${look.design}-${look.theme}.png` })
      }
      await context.close()
    })
  })
}

// Contrast of the fill against its track, >= 3:1 (meaningful graphics). The plain designs only: the classic bar is a gradient.
const luminance = (rgb: string): number => {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
    const c = Number(v) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

for (const look of [LOOKS[0], LOOKS[1]]) {
  test(`progress bars: the fill keeps 3:1 against its track (${look.design} / ${look.theme})`, async ({ browser }) => {
    const { context, page } = await openApp(browser, look, '/games/game-2?tab=live', false, undefined, { pv_trophy_density: '0' })
    await page.waitForLoadState('networkidle')
    const colours = await page.evaluate(() => {
      const bg = (el: Element | null) => (el ? getComputedStyle(el).backgroundColor : '')
      const pair = (bar: string, track: (el: Element) => Element | null, fill: (el: Element) => Element | null) => {
        const el = document.querySelector(bar)
        return el ? { bar, track: bg(track(el)), fill: bg(fill(el)) } : null
      }
      return [
        pair('.pv-gbar-track', (el) => el, (el) => el.firstElementChild),
        pair('.pv-gpins .pv-pin-bar', (el) => el, (el) => el.firstElementChild),
        pair('.pv-arow-bar', (el) => el, (el) => el.firstElementChild),
      ].filter((p) => p !== null)
    })
    expect(colours.length).toBe(3)
    for (const c of colours) expect(contrast(c!.fill, c!.track), `${c!.bar}: ${c!.fill} on ${c!.track}`).toBeGreaterThanOrEqual(3)
    await context.close()
  })
}

// Rigid layout: a figure that changes (the fill grows to 100 %, the line turns gold) moves nothing and resizes nothing around the line.
for (const look of LOOKS) {
  test(`progress bars: a changing figure moves nothing (${look.design} / ${look.theme})`, async ({ browser }) => {
    const { context, page } = await openApp(browser, look, '/')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(600)
    const snapshot = (hostSelector: string) =>
      page.evaluate((selector) => {
        const host = document.querySelectorAll(selector)[1] ?? document.querySelector(selector)
        if (!host) return null
        // Everything but the line itself (its own box may be anything): the host and all other boxes in it
        const line = host.querySelector('.pv-pbar')
        return [host, ...host.querySelectorAll('*')]
          .filter((el) => !line || !line.contains(el))
          .map((el) => {
            const r = el.getBoundingClientRect()
            return [Math.round(r.left * 100), Math.round(r.top * 100), Math.round(r.width * 100), Math.round(r.height * 100)]
          })
      }, hostSelector)
    const change = () =>
      page.evaluate(() => {
        for (const el of document.querySelectorAll<HTMLElement>('.pv-pbar')) {
          el.style.setProperty('--p', '100')
          el.setAttribute('data-complete', 'true')
        }
      })
    for (const host of ['.pv-tile', '.pv-dfig:nth-child(2)']) {
      const before = await snapshot(host)
      expect(before).not.toBeNull()
      await change()
      await page.waitForTimeout(700)
      expect(await snapshot(host), `${host} after the figure changed`).toEqual(before)
    }
    await context.close()
  })
}
