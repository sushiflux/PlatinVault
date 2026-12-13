import { useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { planFit } from './fitText'

/**
 * Makes the name inside `box` (a `.pv-fit` element, see components/ui/FitText.tsx) fit: the longest word on one line and, when
 * `fitHeight` is set, the whole text inside the box's fixed height. It only ever changes the font size (the CSS variable --pv-fit on the
 * box) and the break mode; the box itself keeps its size. Measures again when the box is resized, when the text changes and when a
 * web font arrives.
 */
export function useFitText(box: RefObject<HTMLElement | null>, text: string, hasSubtitle: boolean, fitHeight: boolean): void {
  useLayoutEffect(() => {
    const element = box.current
    const content = element?.firstElementChild as HTMLElement | null | undefined
    if (!element || !content) return
    let lastKey = ''

    const run = () => {
      // A box that is not laid out (hidden) cannot be measured: it is measured when it is shown (the resize observer reports it)
      if (element.clientWidth === 0) return
      const probe = (mode: 'subtitle' | 'free', scale: number): boolean => {
        element.setAttribute('data-fit-break', mode)
        element.style.setProperty('--pv-fit', String(scale))
        // scrollWidth is the width the text really needs (a word longer than the box overflows it), clientWidth the room it has
        if (content.scrollWidth > element.clientWidth) return false
        // Fractional heights (clientHeight and scrollHeight are rounded, and a rounding of one pixel is a visible overflow on a small plaque)
        return !fitHeight || content.getBoundingClientRect().height <= element.getBoundingClientRect().height + 0.01
      }
      const plan = planFit(hasSubtitle, probe)
      // Leave the box in the state of the chosen plan (the last probe may have been a different one)
      element.setAttribute('data-fit-break', plan.mode)
      element.style.setProperty('--pv-fit', String(plan.scale))
      element.setAttribute('data-fit-scale', plan.scale.toFixed(3))
      element.setAttribute('data-fit-state', plan.fits ? 'fit' : 'min')
      // The height of a box that grows with its text must not retrigger the measuring
      lastKey = `${element.clientWidth}x${fitHeight ? element.clientHeight : 0}`
    }

    run()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const key = `${element.clientWidth}x${fitHeight ? element.clientHeight : 0}`
            if (key !== lastKey) run()
          })
    observer?.observe(element)
    // The glyphs get wider or narrower when the web font arrives after the first measurement: measure again then
    const fonts = typeof document === 'undefined' ? undefined : document.fonts
    let disposed = false
    void fonts?.ready?.then(() => {
      if (!disposed) run()
    })
    const onFonts = () => run()
    fonts?.addEventListener?.('loadingdone', onFonts)
    return () => {
      disposed = true
      observer?.disconnect()
      fonts?.removeEventListener?.('loadingdone', onFonts)
    }
  }, [box, text, hasSubtitle, fitHeight])
}
