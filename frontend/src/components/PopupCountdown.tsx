import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'

// The countdown of a trophy popup: a RING around the trophy that depletes like a pie sweep (clockwise from 12 o'clock) in the tier's colour,
// full when the popup appears, gliding smoothly and linearly down to nothing exactly when the queue removes it (utils/animationQueue.ts: the
// popup's whole visible time, slide-in and fade-out included). No number; a calm track ring lies behind the arc.
// One component for the card, the full-screen popup and the in-game overlay page, which all render the same popup components.
//
// It is centred on its positioned parent (the trophy), absolute and out of the flow, so it never changes the popup's size. Purely
// decorative: the remaining time is not information anybody needs, so it is hidden from screen readers.
//
// The arc is a circle with stroke-dashoffset 0 -> 1 (pathLength 1), drawn counter-clockwise from 12 o'clock (see .pv-countdown-arc in
// index.css), so the remaining part always ends at 12 o'clock and its start edge sweeps clockwise. Driven both by the CSS @keyframes and the
// Web Animations API (`element.animate`) so the ring glides continuously at the display's full refresh rate (60 / 120 / 144 Hz) without
// whole-second steps or abrupt jumps. Reduced motion does not change that: the ring glides softly there too (user decision 2026-12-13).

interface PopupCountdownProps {
  // The popup's total visible time; the ring needs exactly this long to run out
  durationMs: number
  // Colour of the arc (the tier's colour, any CSS colour or var())
  color: string
  // Outer diameter of the ring as a CSS length; a percentage refers to the width of the positioned parent
  diameter: string
  // Stroke width as a CSS length
  strokeWidth: string
  // Colour of the track behind the arc; default the calm --track colour (a popup on a fixed dark stage passes a faint tint of its own)
  track?: string
  // A dark rim under the whole ring (a little wider than the stroke) for a popup on a stage that a light page shines through: it keeps the arc and
  // the track apart from each other and from the glow behind them (>= 3:1). Left out = none.
  backing?: string
}

export function PopupCountdown({ durationMs, color, diameter, strokeWidth, track, backing }: PopupCountdownProps) {
  const arcRef = useRef<SVGCircleElement | null>(null)

  useLayoutEffect(() => {
    const el = arcRef.current
    if (!el || typeof el.animate !== 'function' || durationMs <= 0) return
    const animation = el.animate(
      [{ strokeDashoffset: 0 }, { strokeDashoffset: 1 }],
      { duration: durationMs, easing: 'linear', fill: 'both' }
    )
    return () => animation.cancel()
  }, [durationMs])

  return (
    <span
      aria-hidden="true"
      data-popup-countdown=""
      data-duration-ms={durationMs}
      className="pv-countdown pointer-events-none absolute"
      style={
        {
          left: '50%',
          top: '50%',
          width: diameter,
          // Round whatever the parent's shape is (a percentage diameter refers to the parent's WIDTH, a percentage height would not)
          aspectRatio: '1',
          transform: 'translate(-50%, -50%)',
          '--pv-ring-w': strokeWidth,
          '--pv-ring-color': color,
          ...(track ? { '--pv-ring-track': track } : null),
          ...(backing ? { '--pv-ring-backing': backing } : null),
        } as CSSProperties
      }
    >
      <svg className="pv-countdown-svg" focusable="false" aria-hidden="true">
        {backing && <circle className="pv-countdown-backing" />}
        <circle className="pv-countdown-track" />
        <circle
          ref={arcRef}
          data-popup-countdown-arc=""
          className="pv-countdown-arc"
          pathLength={1}
          style={{ '--pv-countdown': `${durationMs}ms` } as CSSProperties}
        />
      </svg>
    </span>
  )
}
