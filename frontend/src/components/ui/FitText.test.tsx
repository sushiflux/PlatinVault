import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FitText } from './FitText'

beforeEach(() => {
  // jsdom has no layout engine: the box never has a width, so the measuring stays out of the way
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('FitText', () => {
  it('shows the complete name as one text without inserted characters', () => {
    const { container } = render(<FitText text="Final Fantasy Resonance" />)
    expect(container.textContent).toBe('Final Fantasy Resonance')
    expect(container.querySelector('.pv-fit')?.getAttribute('data-fit-break')).toBe('free')
    expect(container.querySelector('.pv-fit-seg')).toBeNull()
  })

  it('splits a name with a subtitle into two parts that still read as the name', () => {
    const { container } = render(<FitText text="Warhammer 40,000: Space Marine 2" />)
    const parts = [...container.querySelectorAll('.pv-fit-seg')].map((part) => part.textContent)
    expect(parts).toEqual(['Warhammer 40,000:', 'Space Marine 2'])
    expect(container.textContent).toBe('Warhammer 40,000: Space Marine 2')
    expect(container.querySelector('.pv-fit')?.getAttribute('data-fit-break')).toBe('subtitle')
  })

  it('renders the given tag and class', () => {
    const { container } = render(<FitText as="h3" text="Celeste" className="name" fitHeight />)
    const box = container.querySelector('h3.pv-fit.name')
    expect(box?.textContent).toBe('Celeste')
  })
})
