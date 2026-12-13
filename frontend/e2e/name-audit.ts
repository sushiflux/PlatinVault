// Shared audit of the user rule "a game name is always shown complete" (2026-12-13): used by cabinet-names.spec.ts and game-names.spec.ts.
// `NAME_AUDIT` runs INSIDE the page (page.evaluate), so it must not use anything from this file's scope.

export interface NameReport {
  name: string
  problems: string[]
  fontPx: number
  baseFontPx: number
  scale: number
  /** The smallest allowed size was not enough: the text is shown whole at that size and may run over the edge of its box */
  atFloor: boolean
  /** Size of the frame the name sits in (plaque, tile, row, ...) */
  plaque: { w: number; h: number } | null
  /** Number of text lines the name takes */
  lineCount: number
}

export interface NameAuditArgs {
  /** The box that holds the name (a `.pv-fit` element) */
  selector: string
  names: string[]
  /** The frame the name must stay inside (and whose size is reported) */
  plaqueSelector: string | null
  /** The box has a fixed or limited height the text must not run over */
  limitHeight: boolean
}

/** Checks every element carrying a game name and returns what is wrong with it. */
export const NAME_AUDIT = (args: NameAuditArgs): NameReport[] => {
  const out: NameReport[] = []
  for (const box of document.querySelectorAll<HTMLElement>(args.selector)) {
    const name = (box.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!args.names.includes(name)) continue
    // A box that is not shown (a hidden list, a closed drawer) cannot be measured
    if (box.clientWidth === 0) continue
    const problems: string[] = []
    const inner = (box.firstElementChild as HTMLElement | null) ?? box
    const boxStyle = getComputedStyle(box)
    const innerStyle = getComputedStyle(inner)
    for (const [label, cs] of [['box', boxStyle], ['text', innerStyle]] as const) {
      if (cs.hyphens !== 'none') problems.push(`${label}: hyphens is ${cs.hyphens}`)
      if (cs.overflowWrap !== 'normal') problems.push(`${label}: overflow-wrap is ${cs.overflowWrap}`)
      if (cs.wordBreak !== 'normal') problems.push(`${label}: word-break is ${cs.wordBreak}`)
      if (cs.textOverflow !== 'clip') problems.push(`${label}: text-overflow is ${cs.textOverflow}`)
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') problems.push(`${label}: overflow is ${cs.overflowX}/${cs.overflowY}`)
      const clamp = cs.getPropertyValue('-webkit-line-clamp')
      if (clamp && clamp !== 'none') problems.push(`${label}: line clamp ${clamp}`)
    }
    // No ancestor up to the frame clips the name (overflow other than visible would cut it)
    const frameElement = args.plaqueSelector ? box.closest<HTMLElement>(args.plaqueSelector) : null
    for (let el = box.parentElement; el && el !== frameElement?.parentElement && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el)
      if (cs.textOverflow === 'ellipsis') problems.push(`ancestor ${el.className}: text-overflow ellipsis`)
      const clamp = cs.getPropertyValue('-webkit-line-clamp')
      if (clamp && clamp !== 'none') problems.push(`ancestor ${el.className}: line clamp ${clamp}`)
    }
    // At the size floor (a single word far wider than its room) the text may run over the edge: it is shown whole instead of being cut,
    // so the room checks below do not apply; everything else (overflow visible, no split word, no hyphen) still does
    const atFloor = box.getAttribute('data-fit-state') === 'min'
    if (!atFloor && inner.scrollWidth > box.clientWidth) problems.push(`text is wider than its box (${inner.scrollWidth} > ${box.clientWidth})`)
    if (!atFloor && args.limitHeight && inner.scrollHeight > box.clientHeight + 1) problems.push(`text is taller than its box (${inner.scrollHeight} > ${box.clientHeight})`)

    // Every word on ONE line, and inside the box (and inside the frame it sits in): a word split over two lines has two rects
    const boxRect = box.getBoundingClientRect()
    const frame = (frameElement ?? box).getBoundingClientRect()
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    const lines = new Set<number>()
    const seen: string[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? ''
      for (const match of text.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        const rects = [...range.getClientRects()].filter((r) => r.width > 0)
        seen.push(match[0])
        if (rects.length > 1) problems.push(`word "${match[0]}" is split over ${rects.length} lines`)
        for (const r of rects) {
          lines.add(Math.round(r.top))
          if (!atFloor && (r.left < frame.left - 0.5 || r.right > frame.right + 0.5)) problems.push(`word "${match[0]}" leaves its frame sideways (${r.left.toFixed(1)}..${r.right.toFixed(1)} vs ${frame.left.toFixed(1)}..${frame.right.toFixed(1)})`)
          // The glyph rect of a line is a little taller than its line box: a quarter of the font size of slack
          const slack = 0.25 * parseFloat(innerStyle.fontSize)
          if (!atFloor && (r.top < frame.top - slack || r.bottom > frame.bottom + slack)) problems.push(`word "${match[0]}" leaves its frame vertically`)
          if (!atFloor && args.limitHeight && (r.top < boxRect.top - slack || r.bottom > boxRect.bottom + slack)) problems.push(`word "${match[0]}" leaves the name box vertically (word ${r.top.toFixed(1)}..${r.bottom.toFixed(1)}, box ${boxRect.top.toFixed(1)}..${boxRect.bottom.toFixed(1)}, font ${innerStyle.fontSize}, state ${box.getAttribute('data-fit-state')} scale ${box.getAttribute('data-fit-scale')} break ${box.getAttribute('data-fit-break')})`)
        }
      }
    }
    if (seen.join(' ') !== name) problems.push(`text nodes do not read as the name: "${seen.join(' ')}"`)
    // No inserted hyphen or soft hyphen
    if (/[­]/.test(box.textContent ?? '')) problems.push('soft hyphen in the text')
    out.push({
      name,
      problems,
      fontPx: parseFloat(innerStyle.fontSize),
      baseFontPx: parseFloat(boxStyle.fontSize),
      scale: parseFloat(box.getAttribute('data-fit-scale') ?? '1'),
      atFloor,
      lineCount: lines.size,
      plaque: frameElement ? { w: Math.round(frameElement.getBoundingClientRect().width * 10) / 10, h: Math.round(frameElement.getBoundingClientRect().height * 10) / 10 } : null,
    })
  }
  return out
}
