import { expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { OK_ICON, SEEN_INTRO, settingsStub, stubIcons, trophy } from './helpers'

// The countdown ring of the trophy popups (user decision 2026-12-13, variant "Ring um den Pokal"): measured in a real browser on the pixels that
// are drawn. Its geometry (centred on the trophy, sizes, nothing clipped, nothing moves) is in edge-lines.spec.ts; here: the sweep runs CLOCKWISE
// from 12 o'clock and depletes (the part that is gone is the part just after 12), the arc keeps >= 3:1 against everything around it (the card, the
// glow, the track), in both designs and both themes, for every tier - and, when PV_E2E_SHOTS is set, review screenshots at ~60 % remaining.
// Nothing here talks to a backend: every /api and /hubs request is stubbed.

type Design = 'light' | 'classic'
type Theme = 'light' | 'dark'
type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum'
const LOOKS: { design: Design; theme: Theme }[] = [
  { design: 'light', theme: 'light' },
  { design: 'light', theme: 'dark' },
  { design: 'classic', theme: 'light' },
  { design: 'classic', theme: 'dark' },
]
const TIERS: Tier[] = ['Platinum', 'Gold', 'Silver', 'Bronze']
const SHOTS = process.env.PV_E2E_SHOTS
const SHOT_TAG = process.env.PV_E2E_SHOT_TAG ?? 'ring'
const SECONDS = 10

async function openApp(browser: Browser, look: { design: Design; theme: Theme }, viewport = { width: 1280, height: 720 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  await page.addInitScript(SEEN_INTRO)
  await page.addInitScript(
    ([design, theme]) => {
      localStorage.setItem('pv_ui_language_v1', 'de')
      localStorage.setItem('pv_ui_design_v1', design)
      localStorage.setItem('companion_vault_theme_v2', theme)
    },
    [look.design, look.theme] as const
  )
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/settings') return route.fulfill({ json: settingsStub({ uiDesign: look.design }) })
    if (url.pathname === '/api/games') return route.fulfill({ json: [] })
    if (url.pathname === '/api/live/status') return route.fulfill({ json: { runningGameName: null } })
    if (url.pathname.startsWith('/api/live/events')) return route.fulfill({ json: { instanceId: 'e2e', events: [], lastId: 0 } })
    return route.fulfill({ status: 404, json: { error: 'e2e stub' } })
  })
  await page.route((url) => url.pathname.startsWith('/hubs/'), (route) => route.abort())
  await stubIcons(page)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  return { context, page }
}

async function show(page: Page, mode: 'card' | 'fullscreen', tier: Tier): Promise<void> {
  await page.evaluate(
    `import('/src/utils/animationQueue.ts').then((q) => q.animationQueue.enqueueAchievement(${JSON.stringify(trophy(OK_ICON, { rarityTier: tier }))}, { position: '${mode === 'card' ? 'top-right' : 'fullscreen'}', seconds: ${SECONDS} }))`
  )
  await expect(page.locator(mode === 'card' ? '.pv-popup-card' : '[data-fullscreen-achievement]')).toBeVisible()
  // The entry animations (card slide, trophy build-up, text) are over after about this long; the popup stays 10 s
  await page.waitForTimeout(2600)
}

/** Pins the ring at `remaining` (1 = full, 0 = gone), waits for two painted frames and returns its centre, outer diameter, stroke and colours. */
async function pinRing(page: Page, remaining: number) {
  const info = await page.evaluate(
    async ({ remaining: left, ms }) => {
      const ring = document.querySelector<HTMLElement>('[data-popup-countdown]')!
      const arc = ring.querySelector<SVGCircleElement>('[data-popup-countdown-arc]')!
      const track = ring.querySelector<SVGCircleElement>('.pv-countdown-track')!
      for (const animation of arc.getAnimations()) {
        animation.pause()
        animation.currentTime = (1 - left) * ms
      }
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
      const normalise = (css: string) => {
        const c = document.createElement('canvas').getContext('2d')!
        c.fillStyle = '#000'
        c.fillStyle = css
        return c.fillStyle as string
      }
      const r = ring.getBoundingClientRect()
      return {
        cx: (r.left + r.right) / 2,
        cy: (r.top + r.bottom) / 2,
        diameter: r.width,
        stroke: parseFloat(getComputedStyle(arc).strokeWidth),
        arc: normalise(getComputedStyle(arc).stroke),
        track: getComputedStyle(track).stroke,
        offset: parseFloat(getComputedStyle(arc).strokeDashoffset),
      }
    },
    { remaining, ms: SECONDS * 1000 }
  )
  return info
}

type Ring = Awaited<ReturnType<typeof pinRing>>

/** The rendered colour (r, g, b) at the given page points, read from a screenshot. */
async function pixelsAt(page: Page, points: { x: number; y: number }[]): Promise<number[][]> {
  const png = await page.screenshot({ animations: 'allow' })
  return page.evaluate(
    async ({ base64, list }) => {
      const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return list.map((p) => Array.from(ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data).slice(0, 3))
    },
    { base64: png.toString('base64'), list: points }
  )
}

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const distance = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

/** A point on the ring at `angle` degrees clockwise from 12 o'clock, `offset` px outside (+) or inside (-) the stroke's middle line. */
const onRing = (ring: Ring, angle: number, offset = 0) => {
  const radius = ring.diameter / 2 - ring.stroke / 2 + offset
  const rad = (angle * Math.PI) / 180
  return { x: ring.cx + radius * Math.sin(rad), y: ring.cy - radius * Math.cos(rad) }
}

const record: Record<string, unknown> = {}
test.afterAll(() => {
  if (SHOTS && Object.keys(record).length > 0) writeFileSync(`${SHOTS}/${SHOT_TAG}-contrast-${process.pid}.json`, JSON.stringify(record, null, 1))
})

for (const look of LOOKS) {
  const name = `${look.design} / ${look.theme}`

  for (const mode of ['card', 'fullscreen'] as const) {
    test.describe(`${mode} ring (${name})`, () => {
      for (const tier of TIERS) {
        test(`${tier}: depletes clockwise from 12 o'clock and keeps 3:1 against the surface, the glow and the track`, async ({ browser }) => {
          const { context, page } = await openApp(browser, look)
          await show(page, mode, tier)

          // A quarter of the time is gone: the first quarter after 12 o'clock (12 -> 3 o'clock) is empty, the other three are drawn
          const ring = await pinRing(page, 0.75)
          expect(Math.abs(ring.offset - 0.25)).toBeLessThan(0.02)
          const drawn = [135, 225, 315]
          const samples = await pixelsAt(page, [
            ...[10, 45, 80].map((a) => onRing(ring, a)),
            ...drawn.map((a) => onRing(ring, a)),
            // the surface right outside the arc's edge, where a glow is strongest (inside lies the trophy itself, which is no background)
            ...drawn.flatMap((a) => [onRing(ring, a, ring.stroke / 2 + 1.5), onRing(ring, a, ring.stroke / 2 + 3)]),
          ])
          const colour = hexToRgb(ring.arc)
          const empty = samples.slice(0, 3)
          const full = samples.slice(3, 6)
          const around = samples.slice(6)
          for (const [i, px] of empty.entries()) expect(distance(px, colour), `empty part, sample ${i}, is not the arc's colour`).toBeGreaterThan(24)
          for (const [i, px] of full.entries()) expect(distance(px, colour), `drawn part, sample ${i}, is the arc's colour`).toBeLessThanOrEqual(6)

          // The arc against its track, the card / stage and the glow right at its edge
          const worstTrack = Math.min(...empty.map((px) => contrast(colour, px)))
          const worstAround = Math.min(...around.map((px) => contrast(colour, px)))
          record[`${mode} ${name} ${tier}`] = { arc: ring.arc, vsTrack: +worstTrack.toFixed(2), vsSurroundingAndGlow: +worstAround.toFixed(2) }
          expect(worstTrack, 'arc against the track').toBeGreaterThanOrEqual(3)
          expect(worstAround, 'arc against the surface incl. the glow right beside it').toBeGreaterThanOrEqual(3)

          // Further on it keeps depleting: 40 % left = 60 % gone, i.e. the ring is empty from 12 o'clock up to 216 degrees
          const later = await pinRing(page, 0.4)
          const [gone, kept] = await pixelsAt(page, [onRing(later, 200), onRing(later, 235)])
          expect(distance(gone, colour), 'at 40 % left, 200 degrees is already gone').toBeGreaterThan(24)
          expect(distance(kept, colour), 'at 40 % left, 235 degrees is still drawn').toBeLessThanOrEqual(6)
          await context.close()
        })
      }
    })
  }
}

// Review screenshots at about 60 % remaining (only when a folder is mounted, see run-e2e.ps1 -Shots)
const SHOT_LOOKS: { name: string; look: { design: Design; theme: Theme } }[] = [
  { name: 'minimal-hell', look: { design: 'light', theme: 'light' } },
  { name: 'minimal-dunkel', look: { design: 'light', theme: 'dark' } },
  { name: 'klassisch-dunkel', look: { design: 'classic', theme: 'dark' } },
]

test.describe('review screenshots', () => {
  test.skip(!SHOTS, 'PV_E2E_SHOTS is not set')
  for (const { name, look } of SHOT_LOOKS) {
    for (const tier of TIERS) {
      test(`card ${name} ${tier}`, async ({ browser }) => {
        const { context, page } = await openApp(browser, look)
        await show(page, 'card', tier)
        await pinRing(page, 0.6)
        const box = (await page.locator('.pv-popup-card').boundingBox())!
        await page.screenshot({
          path: `${SHOTS}/${SHOT_TAG}-karte-${name}-${tier}.png`,
          animations: 'allow',
          clip: { x: Math.max(0, box.x - 40), y: Math.max(0, box.y - 30), width: box.width + 80, height: box.height + 70 },
        })
        await context.close()
      })
    }
    test(`full screen ${name} Gold`, async ({ browser }) => {
      const { context, page } = await openApp(browser, look)
      await show(page, 'fullscreen', 'Gold')
      await pinRing(page, 0.6)
      await page.screenshot({ path: `${SHOTS}/${SHOT_TAG}-vollbild-${name}-Gold.png`, animations: 'allow' })
      await context.close()
    })
  }
  test('full screen classic dark Platinum, phone portrait', async ({ browser }) => {
    const { context, page } = await openApp(browser, { design: 'classic', theme: 'dark' }, { width: 390, height: 844 })
    await show(page, 'fullscreen', 'Platinum')
    await pinRing(page, 0.6)
    await page.screenshot({ path: `${SHOTS}/${SHOT_TAG}-vollbild-klassisch-dunkel-Platinum-handy.png`, animations: 'allow' })
    await context.close()
  })
})
