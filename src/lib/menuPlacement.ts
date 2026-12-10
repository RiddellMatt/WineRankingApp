/**
 * Where a dropdown menu opens: below its button when it fits above the tab
 * bar, otherwise on the side with more room, capped to that room so the menu
 * scrolls inside instead of running off screen.
 */

export interface MenuPlacement {
  above: boolean
  /** Pixels; null keeps the stylesheet's max height. */
  maxHeight: number | null
}

/** Gap between the button and the menu, plus a margin from the screen edge. */
const MENU_GAP = 6
const EDGE_GAP = 8

export function placeMenuInSpace(
  trigger: { top: number; bottom: number },
  menuHeight: number,
  visibleTop: number,
  visibleBottom: number,
): MenuPlacement {
  const below = visibleBottom - trigger.bottom - MENU_GAP - EDGE_GAP
  const above = trigger.top - visibleTop - MENU_GAP - EDGE_GAP
  if (menuHeight <= below) return { above: false, maxHeight: null }
  if (menuHeight <= above) return { above: true, maxHeight: null }
  const useAbove = above > below
  return { above: useAbove, maxHeight: Math.max(0, Math.floor(useAbove ? above : below)) }
}

/** Resolves a CSS length expression (which may use custom properties) to pixels. */
function cssLength(expression: string): number {
  const probe = document.createElement('div')
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;height:${expression}`
  document.body.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  return height
}

/** The nearest ancestor that clips overflow (the screen's scroll area), if any. */
function clippingAncestor(el: Element): Element | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(node).overflowY)) return node
  }
  return null
}

/**
 * Places a menu next to its button, keeping it inside the scroll area that
 * would clip it and clear of the status bar and the tab bar.
 */
export function placeMenuNear(trigger: Element, menuHeight: number): MenuPlacement {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight
  let visibleTop = cssLength('var(--safe-top, env(safe-area-inset-top, 0px))')
  let visibleBottom = viewportHeight - cssLength('calc(var(--tab-bar-height, 0px) + var(--safe-bottom, 0px))')
  const clip = clippingAncestor(trigger)
  if (clip) {
    const bounds = clip.getBoundingClientRect()
    visibleTop = Math.max(visibleTop, bounds.top)
    visibleBottom = Math.min(visibleBottom, bounds.bottom)
  }
  return placeMenuInSpace(trigger.getBoundingClientRect(), menuHeight, visibleTop, visibleBottom)
}
