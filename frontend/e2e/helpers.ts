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
    popupScope: 'all',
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

// ---------------------------------------------------------------------------------------------------------------------------------
// Stubbed answers of the game page, the pins and the trophy statistics: the pages that carry progress bars. One list of fixtures for every
// spec that needs a game with figures (nothing here is real data).

export const GAME_APP_ID = 1002

/** One answer of the stubbed backend for the game page and everything that hangs on it, or null when the path is not one of those. */
export function gameApiAnswer(pathname: string): unknown | null {
  const ach = (apiName: string, over: Record<string, unknown>) => ({
    ...trophy(OK_ICON, { apiName, displayName: `Trophy ${apiName}`, description: 'A description that is long enough to wrap onto a second line of a card.' }),
    ...over,
  })
  const achievements = [
    ach('a1', { achieved: true, rarityTier: 'Bronze' }),
    ach('a2', { achieved: false, unlockTime: null, rarityTier: 'Silver', progressCurrent: 312, progressMax: 500 }),
    ach('a3', { achieved: false, unlockTime: null, rarityTier: 'Gold', progressCurrent: 40, progressMax: 100 }),
    ach('a4', { achieved: false, unlockTime: null, rarityTier: 'Gold' }),
  ]
  if (pathname === '/api/games/game-2') {
    return {
      id: 'id-2',
      slug: 'game-2',
      title: 'Bravo',
      subtitle: '',
      steamAppId: GAME_APP_ID,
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
      tabs: [],
      checkedItemKeys: [],
      language: 'de',
      translation: { language: 'de', sourceLanguage: 'de', state: 'original', totalTabs: 0, translatedTabs: 0, running: false, error: null, providerMessage: null },
    }
  }
  if (pathname === '/api/live/achievements') {
    return {
      game: {
        appId: GAME_APP_ID,
        name: 'Bravo',
        headerImage: '',
        backgroundImage: '',
        isRunning: false,
        playtimeForeverMinutes: 0,
        playtime2WeeksMinutes: 0,
        formattedPlaytimeTotal: '',
        formattedPlaytimeRecent: '',
        formattedLastPlayed: '',
        linkedGuideSlug: 'game-2',
      },
      achievements,
      rarity: { state: 'ok', fetchedAt: null, message: null, detail: null },
      totalCount: 4,
      achievedCount: 1,
      remainingCount: 3,
      progressPercentage: 25,
      is100Percent: false,
      platinum: { achieved: 0, total: 0 },
      gold: { achieved: 0, total: 2 },
      silver: { achieved: 0, total: 1 },
      bronze: { achieved: 1, total: 1 },
      latestAchievement: null,
      syncedGuideItemsCount: 0,
    }
  }
  if (pathname === '/api/games/game-2/stats') {
    return {
      appId: GAME_APP_ID,
      releaseDate: null,
      comingSoon: false,
      developers: [],
      publishers: [],
      genres: [],
      metacriticScore: null,
      achievementsTotal: 4,
      reviewScoreDesc: null,
      reviewTotal: null,
      reviewPositive: null,
      reviewPercentPositive: null,
      currentPlayers: null,
      news: [],
      latestUpdate: null,
      player: {
        playtimeHours: 3,
        playtime2WeeksHours: 1,
        lastPlayed: null,
        achievementsUnlocked: 1,
        achievementsTotal: 4,
        progressPercent: 25,
        rarestUnlockedName: null,
        rarestUnlockedPercent: null,
        firstUnlock: null,
        lastUnlock: null,
      },
    }
  }
  if (pathname === '/api/games/game-2/series') {
    const game = (igdbId: number, over: Record<string, unknown>) => ({
      igdbId,
      name: `Series game ${igdbId}`,
      coverUrl: null,
      releaseYear: 2020 + igdbId,
      steamAppId: 2000 + igdbId,
      owned: true,
      inVault: true,
      slug: `series-${igdbId}`,
      trophiesUnlocked: 5,
      trophiesTotal: 20,
      isCurrent: false,
      ...over,
    })
    return { name: 'Test series', source: 'collection', games: [game(1, {}), game(2, { isCurrent: true, slug: 'game-2', trophiesUnlocked: 1, trophiesTotal: 4 })] }
  }
  if (pathname === '/api/steam/library') {
    const owned = (appId: number, name: string, unlocked: number, total: number) => ({
      appId,
      name,
      playtimeHours: 5,
      coverUrl: '',
      heroBannerUrl: '',
      headerImageUrl: '',
      alreadyInVault: true,
      existingSlug: `game-${appId - 1000}`,
      isFavorite: true,
      lastPlayedAt: null,
      trophiesUnlocked: unlocked,
      trophiesTotal: total,
    })
    return { resolvedSteamId: '1', totalGames: 2, games: [owned(1001, 'Alpha', 10, 10), owned(1002, 'Bravo', 3, 12)] }
  }
  if (pathname === '/api/live/pins') return { appId: GAME_APP_ID, apiNames: ['a2', 'a3', 'a1'], max: 10 }
  if (pathname === '/api/guide/topics') return []
  if (pathname === '/api/steam/library/summary') {
    return { libraryGameCount: 2, gamesWithAchievements: 2, trophiesUnlocked: 13, trophiesTotal: 22, perfectGames: 1, scanning: false, scanDone: 2, scanTotal: 2 }
  }
  return null
}
