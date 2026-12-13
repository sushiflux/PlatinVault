import { useMemo, useRef } from 'react'
import type { CSSProperties } from 'react'
import { splitSubtitle } from '../../utils/fitText'
import { useFitText } from '../../utils/useFitText'
import './fit-text.css'

/**
 * A GAME NAME that is always shown COMPLETE: never cut (no ellipsis, line clamp or hidden overflow), a word is never split or hyphenated.
 * When it does not fit, the text gets smaller (see utils/fitText.ts) instead. Lines break between words only: at a subtitle separator
 * (":", " - ", " – ") first, otherwise balanced, so "Final Fantasy" tends to stay together. (User rule 2026-12-13, valid everywhere in the app.)
 *
 * The box is sized by the caller's class. Three ways to give it room:
 * - `fitHeight`: the box has a fixed height (a plaque) and the text shrinks until it fits that too.
 * - `lines`: the box grows with its text up to that many lines (`max-block-size` of N line heights of the box); a longer name shrinks until
 *   it fits. `lines={1}` is a one-line slot: the name shrinks to one line. The caller's line-height must be unitless (it scales with the text).
 *   `lines="css"`: the number comes from the caller's CSS (the custom property `--pv-fit-lines`, e.g. changed by a container query).
 * - neither: the box grows with the text and only the longest word has to fit the width.
 */
export function FitText({
  text,
  as: Tag = 'span',
  className = '',
  fitHeight = false,
  lines,
  id,
}: {
  text: string
  as?: 'span' | 'div' | 'h1' | 'h2' | 'h3'
  className?: string
  fitHeight?: boolean
  lines?: number | 'css'
  id?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const parts = useMemo(() => splitSubtitle(text), [text])
  useFitText(ref, text, parts !== null, fitHeight || lines !== undefined)
  return (
    <Tag
      ref={ref as never}
      id={id}
      className={`pv-fit ${className}`.trim()}
      data-fit-break={parts ? 'subtitle' : 'free'}
      data-fit-lines={lines}
      style={typeof lines === 'number' ? ({ '--pv-fit-lines': lines } as CSSProperties) : undefined}
    >
      <span className="pv-fit-text">
        {parts ? (
          <>
            <span className="pv-fit-seg">{parts[0]}</span> <span className="pv-fit-seg">{parts[1]}</span>
          </>
        ) : (
          text
        )}
      </span>
    </Tag>
  )
}
