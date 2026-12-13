// Shrink-to-fit logic for names that must always be shown COMPLETE (no ellipsis, no clamp, no split or hyphenated word).
// Pure functions only: the DOM measuring lives in useFitText.ts, which hands a `fits` callback to these.

/**
 * Smallest size the text may shrink to, as a share of its normal size. At 0.3 even a 36-letter single word fits the smallest plaque of the
 * trophy cabinet on a phone; below that the text would be a smudge, so the floor stays (the box then lets the text run over its edge
 * instead of cutting it).
 */
export const FIT_MIN_SCALE = 0.3

/** How a name breaks: at the subtitle separator first ("Warhammer 40,000:" / "Space Marine 2") or freely between words (balanced). */
export type BreakMode = 'subtitle' | 'free'

/**
 * Splits a name at its first subtitle separator: a colon followed by a space, or a dash with spaces around it (" - ", " – ", " — ").
 * The separator stays at the end of the first part. Returns null when the name has no subtitle (or the subtitle would be empty).
 */
export function splitSubtitle(name: string): [string, string] | null {
  const match = /^(\S.*?(?::|\s[-–—]))\s+(\S.*)$/.exec(name.trim())
  const head = match?.[1]
  const tail = match?.[2]
  return head && tail ? [head, tail] : null
}

export interface FitResult {
  /** Share of the normal font size, FIT_MIN_SCALE..1 */
  scale: number
  /** False when even the smallest allowed size does not fit (the text is then shown at that size and may run over the edge) */
  fits: boolean
}

/**
 * The largest scale in [min, 1] at which `fits` holds: 1 when the text fits as it is, else a bisection (the wrapping changes in steps, so
 * a proportional guess is not enough). The returned scale is always one that was measured as fitting, unless even `min` does not.
 */
export function largestFit(fits: (scale: number) => boolean, min: number = FIT_MIN_SCALE, steps = 8): FitResult {
  if (fits(1)) return { scale: 1, fits: true }
  if (!fits(min)) return { scale: min, fits: false }
  let low = min
  let high = 1
  for (let i = 0; i < steps; i++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  return { scale: low, fits: true }
}

/** The natural break (at the subtitle) wins as long as it costs at most this share of the size a free break would allow. */
export const SUBTITLE_PREFERENCE = 0.9

export interface FitPlan extends FitResult {
  mode: BreakMode
}

/**
 * Chooses how the name breaks and how small it gets. A name with a subtitle is tried with the break at the separator first; the free
 * (balanced) break is only used when the separator break would need a clearly smaller font. A name without a subtitle always breaks freely.
 */
export function planFit(hasSubtitle: boolean, fits: (mode: BreakMode, scale: number) => boolean, min: number = FIT_MIN_SCALE): FitPlan {
  if (!hasSubtitle) return { mode: 'free', ...largestFit((scale) => fits('free', scale), min) }
  const natural = largestFit((scale) => fits('subtitle', scale), min)
  if (natural.fits && natural.scale === 1) return { mode: 'subtitle', ...natural }
  const free = largestFit((scale) => fits('free', scale), min)
  if (natural.fits && (!free.fits || natural.scale >= free.scale * SUBTITLE_PREFERENCE)) return { mode: 'subtitle', ...natural }
  if (free.fits) return { mode: 'free', ...free }
  return { mode: 'subtitle', ...natural }
}
