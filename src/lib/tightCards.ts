import { useCallback, useState } from 'react'

/**
 * Below this width in rem, a menu result card has no room for the score, the
 * text and the price in one row. A 375px phone at the default text size is
 * about 21.7rem wide, so it keeps the one-row card.
 */
export const TIGHT_CARD_REM = 21.5

/** The card is narrow for the text size: a large Dynamic Type size, or a very small phone. */
export function isTightCard(widthPx: number, rootPx: number): boolean {
  return widthPx > 0 && rootPx > 0 && widthPx / rootPx < TIGHT_CARD_REM
}

/**
 * Whether the cards in a list are tight, and the ref to put on the list.
 * Measured here rather than with a container query: WebKit has made a query
 * container the containing block for fixed children, which would trap the
 * 21+ dialog that opens from a card, and iOS 15 has no container queries.
 */
export function useTightCards(): [(list: HTMLElement | null) => (() => void) | undefined, boolean] {
  const [tight, setTight] = useState(false)
  const ref = useCallback((list: HTMLElement | null) => {
    if (!list) return
    const measure = () => {
      const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setTight(isTightCard(list.getBoundingClientRect().width, rootPx))
    }
    measure()
    // A new text size changes the list's height, so this also catches Dynamic Type.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(list)
    return () => observer?.disconnect()
  }, [])
  return [ref, tight]
}
