import { describe, expect, it } from 'vitest'
import { FIT_MIN_SCALE, largestFit, planFit, splitSubtitle } from './fitText'
import type { BreakMode } from './fitText'

describe('splitSubtitle', () => {
  it('splits after a colon followed by a space and keeps the separator on the first part', () => {
    expect(splitSubtitle('Warhammer 40,000: Space Marine 2')).toEqual(['Warhammer 40,000:', 'Space Marine 2'])
    expect(splitSubtitle("Hellblade: Senua's Sacrifice")).toEqual(['Hellblade:', "Senua's Sacrifice"])
    expect(splitSubtitle('Ratchet & Clank: Rift Apart')).toEqual(['Ratchet & Clank:', 'Rift Apart'])
  })

  it('splits at a dash with spaces around it (hyphen, en dash, em dash)', () => {
    expect(splitSubtitle('Alan Wake - Remastered')).toEqual(['Alan Wake -', 'Remastered'])
    expect(splitSubtitle('Alan Wake – Remastered')).toEqual(['Alan Wake –', 'Remastered'])
    expect(splitSubtitle('Alan Wake — Remastered')).toEqual(['Alan Wake —', 'Remastered'])
  })

  it('splits only at the first separator', () => {
    expect(splitSubtitle('The Legend of Zelda: Breath of the Wild - Master Edition')).toEqual([
      'The Legend of Zelda:',
      'Breath of the Wild - Master Edition',
    ])
  })

  it('leaves names without a subtitle alone, also a hyphen or colon inside a word', () => {
    expect(splitSubtitle('Final Fantasy Resonance')).toBeNull()
    expect(splitSubtitle('Marvel’s Spider-Man')).toBeNull()
    expect(splitSubtitle('Re:Zero')).toBeNull()
    expect(splitSubtitle('Doom:')).toBeNull()
    expect(splitSubtitle('Doom: ')).toBeNull()
    expect(splitSubtitle('')).toBeNull()
  })
})

describe('largestFit', () => {
  it('keeps the normal size when the text fits', () => {
    expect(largestFit(() => true)).toEqual({ scale: 1, fits: true })
  })

  it('finds the largest scale that fits, never above the limit', () => {
    const limit = 0.62
    const result = largestFit((scale) => scale <= limit)
    expect(result.fits).toBe(true)
    expect(result.scale).toBeLessThanOrEqual(limit)
    expect(result.scale).toBeGreaterThan(limit - 0.01)
  })

  it('returns a scale that was measured as fitting', () => {
    const measured: number[] = []
    const result = largestFit((scale) => {
      const fits = scale <= 0.5
      if (fits) measured.push(scale)
      return fits
    })
    expect(measured).toContain(result.scale)
  })

  it('stops at the floor and says so when even that does not fit', () => {
    expect(largestFit(() => false)).toEqual({ scale: FIT_MIN_SCALE, fits: false })
    expect(largestFit((scale) => scale <= 0.1, 0.4)).toEqual({ scale: 0.4, fits: false })
  })

  it('accepts exactly the floor', () => {
    expect(largestFit((scale) => scale <= FIT_MIN_SCALE)).toEqual({ scale: FIT_MIN_SCALE, fits: true })
  })

  it('never measures below the floor', () => {
    const asked: number[] = []
    largestFit((scale) => {
      asked.push(scale)
      return false
    }, 0.45)
    expect(Math.min(...asked)).toBeGreaterThanOrEqual(0.45)
  })
})

describe('planFit', () => {
  const limits = (subtitle: number, free: number) => (mode: BreakMode, scale: number) => scale <= (mode === 'subtitle' ? subtitle : free)

  it('breaks a name without a subtitle freely', () => {
    expect(planFit(false, limits(0.1, 0.7))).toMatchObject({ mode: 'free', fits: true })
  })

  it('breaks at the subtitle when that fits as it is', () => {
    expect(planFit(true, limits(1, 1))).toEqual({ mode: 'subtitle', scale: 1, fits: true })
  })

  it('prefers the subtitle break while it costs less than a tenth of the size', () => {
    const plan = planFit(true, limits(0.95, 1))
    expect(plan.mode).toBe('subtitle')
    expect(plan.scale).toBeLessThanOrEqual(0.95)
  })

  it('falls back to the free break when the subtitle break needs a clearly smaller font', () => {
    const plan = planFit(true, limits(0.5, 0.8))
    expect(plan.mode).toBe('free')
    expect(plan.scale).toBeGreaterThan(0.7)
  })

  it('uses the one that fits when only one does', () => {
    const only = (wanted: BreakMode) => (mode: BreakMode, scale: number) => mode === wanted && scale <= 0.4
    expect(planFit(true, only('free'), 0.3)).toMatchObject({ mode: 'free', fits: true })
    expect(planFit(true, only('subtitle'), 0.3)).toMatchObject({ mode: 'subtitle', fits: true })
  })

  it('shows the smallest size at the natural break when nothing fits', () => {
    expect(planFit(true, () => false)).toEqual({ mode: 'subtitle', scale: FIT_MIN_SCALE, fits: false })
    expect(planFit(false, () => false)).toEqual({ mode: 'free', scale: FIT_MIN_SCALE, fits: false })
  })
})
