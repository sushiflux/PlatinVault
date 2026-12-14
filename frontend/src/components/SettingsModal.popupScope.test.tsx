import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SettingsResponseDto, UpdateSettingsRequest } from '../api/types'
import { animationQueue } from '../utils/animationQueue'
import { SettingsModal } from './SettingsModal'

// The popups of the position tests must not play a sound in a test
vi.mock('../utils/audio', async (importOriginal) => {
  const original = await importOriginal<typeof import('../utils/audio')>()
  return {
    ...original,
    soundEngine: { setEnabled: vi.fn(), setVolume: vi.fn(), setTheme: vi.fn(), preview: vi.fn(), playTrophyUnlock: vi.fn(), playPlatinumFanfare: vi.fn() },
  }
})

const fetchSettings = vi.hoisted(() => vi.fn<() => Promise<SettingsResponseDto>>())
const updateSettings = vi.hoisted(() => vi.fn<(payload: UpdateSettingsRequest) => Promise<SettingsResponseDto>>())
vi.mock('../api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api/client')>()
  return {
    ...original,
    fetchSettings,
    updateSettings,
    fetchBridgeTokenStatus: vi.fn(() => Promise.resolve({ configured: false })),
  }
})

function settings(popupScope?: 'all' | 'vault'): SettingsResponseDto {
  return {
    geminiModel: 'gemini-3.8-flash',
    claudeModel: 'claude-sonnet-4-5',
    openAiModel: 'gpt-4o',
    steamUserId: '',
    autoDetectGame: true,
    playSounds: true,
    soundVolume: 0.15,
    soundTheme: 'kristall',
    popupPosition: 'top-right',
    popupTarget: 'both',
    popupSeconds: 5,
    popupScope,
    language: 'german',
    uiLanguage: 'de',
    autoTranslate: true,
    hasGeminiKey: false,
    geminiKeyHint: '',
    hasClaudeKey: false,
    claudeKeyHint: '',
    hasOpenAiKey: false,
    openAiKeyHint: '',
    hasSteamKey: false,
    steamKeyHint: '',
    hasTwitchKey: false,
    twitchKeyHint: '',
    twitchStreamsEnabled: true,
    achievementNotesEnabled: true,
    aiSelectionMode: 'default',
    aiDefaultProvider: null,
    aiAutoFallback: true,
    researchBlocks: { scope: null, focus: [], spoilers: null, presentation: null },
    researchBlocksPolicy: { scope: [], focus: [], spoilers: [], presentation: [] },
    autoSwitchGameEnabled: true,
    updateChannel: 'none',
  }
}

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SettingsModal open initialTab="live" onClose={() => {}} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  fetchSettings.mockReset()
  updateSettings.mockReset()
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  animationQueue.clearQueue()
})

const choice = async (scope: 'all' | 'vault') =>
  (await screen.findByRole('button', { name: scope === 'all' ? 'Jedes gespielte Spiel' : 'Nur Spiele in PlatinVault' })) as HTMLButtonElement

describe('Settings > Live & Sound: Trophäen-Popups für', () => {
  it('renders a labelled two-way choice with an explanation, "all" by default', async () => {
    fetchSettings.mockResolvedValue(settings())
    renderModal()
    expect(await choice('all')).toBeTruthy()
    await waitFor(async () => expect((await choice('all')).getAttribute('aria-pressed')).toBe('true'))
    expect((await choice('vault')).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('group', { name: 'Trophäen-Popups für' })).toBeTruthy()
    expect(screen.getByText(/auch für Spiele, die du nicht hinzugefügt hast/)).toBeTruthy()
  })

  it('shows the stored "vault" choice', async () => {
    fetchSettings.mockResolvedValue(settings('vault'))
    renderModal()
    await waitFor(async () => expect((await choice('vault')).getAttribute('aria-pressed')).toBe('true'))
    expect((await choice('all')).getAttribute('aria-pressed')).toBe('false')
  })

  it('sends popupScope on save and stays in place', async () => {
    fetchSettings.mockResolvedValue(settings('all'))
    updateSettings.mockImplementation((payload) => Promise.resolve(settings(payload.popupScope)))
    renderModal()
    fireEvent.click(await choice('vault'))
    expect((await choice('vault')).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(await screen.findByRole('button', { name: /speichern/i }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings.mock.calls[0]![0].popupScope).toBe('vault')
    // Still on the same tab with the same choice after saving
    await waitFor(async () => expect((await choice('vault')).getAttribute('aria-pressed')).toBe('true'))
  })
})
