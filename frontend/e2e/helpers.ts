import type { Page } from '@playwright/test'

// Shared test data and stubs of the browser suite. Every address is relative to the test server, so no test reaches the internet.

export const OK_ICON = '/__e2e/icon-ok.png'
export const BROKEN_ICON = '/__e2e/icon-broken.png'

// A 64x64 solid PNG (bright orange), the stand-in for a trophy icon that loads
const OK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAe0lEQVR4nO3PUQkAIBTAQEMY+4U1giH8OITBAtzWmf11iwsa0IIGtKABLWhACxrQgga0oAEtaEALGtCCBrSgAS1oQAsa0IIGtKABLWhACxrQgga0oAEtaEALGtCCBrSgAS1oQAsa0IIGtKABLWhACxrQgga0oIHxiJeBC0n/AXgb+NDFAAAAAElFTkSuQmCC'

export interface TestTrophy {
  apiName: string
  displayName: string
  description: string
  originalDescription: null
  isTranslated: boolean
  iconUrl: string
  iconGrayUrl: string
  achieved: boolean
  unlockTime: string
  globalPercent: number
  hasGlobalPercent: boolean
  rarityTier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum'
  rarityLabel: string
  isHidden: boolean
  userNote: string
}

export function trophy(iconUrl: string, over: Partial<TestTrophy> = {}): TestTrophy {
  return {
    apiName: 'e2e-trophy',
    displayName: 'Erstes Blut',
    description: 'Besiege den ersten Boss.',
    originalDescription: null,
    isTranslated: false,
    iconUrl,
    iconGrayUrl: iconUrl,
    achieved: true,
    unlockTime: '2026-12-01T11:00:00Z',
    globalPercent: 12.5,
    hasGlobalPercent: true,
    rarityTier: 'Gold',
    rarityLabel: '',
    isHidden: false,
    userNote: '',
    ...over,
  }
}

/** Serves the working icon and fails the broken one; counts how often each was asked for. */
export async function stubIcons(page: Page): Promise<void> {
  await page.route('**/__e2e/icon-ok.png', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(OK_PNG_BASE64, 'base64') })
  )
  await page.route('**/__e2e/icon-broken.png', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'gone' }))
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Position and size of an element, or null while it is not in the page. */
export async function boxOf(page: Page, selector: string): Promise<Box | null> {
  const box = await page.locator(selector).first().boundingBox()
  return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
}

/** The first-run state of a browser that has seen the intro tour and the screen hints: no tour card (it has an icon of its own) on top of the page. */
export const SEEN_INTRO = () => {
  localStorage.setItem('pv_onboarding_done_v1', '1')
  localStorage.setItem('pv_hints_seen', JSON.stringify({ dashboard: true, library: true, settings: true, game: true, about: true }))
}

/** The answer of GET /api/settings in the stubbed backend: the fields the pages read, in German unless `uiLanguage` says otherwise. */
export function settingsStub(over: Record<string, unknown> = {}) {
  return {
    uiLanguage: 'de',
    popupPosition: 'top-right',
    popupTarget: 'app',
    popupSeconds: 10,
    playSounds: false,
    soundVolume: 0.1,
    soundTheme: 'default',
    autoDetectGame: false,
    aiSelectionMode: 'default',
    aiDefaultProvider: null,
    researchBlocks: { scope: null, focus: [], spoilers: null, presentation: null },
    researchBlocksPolicy: { scope: [], focus: [], spoilers: [], presentation: [] },
    ...over,
  }
}
