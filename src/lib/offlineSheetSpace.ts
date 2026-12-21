import { solveOfflineSheet, type OfflineBannerRest, type OfflineSheetLayout } from './offlineBannerSpace'

/**
 * Sheets and dialogs the offline banner floats over. The confirm sheet and the
 * save-account sheet sit above the banner, so they aren't here.
 */
const PANELS = [
  '.modal-backdrop:not(.confirm-sheet-backdrop) > .modal',
  '.share-sheet-panel',
  '.rank-reveal-panel',
  '.taste-quiz',
].join(', ')

/** The part that scrolls above a pinned footer; other sheets scroll whole. */
const BODIES = [
  '.wine-form-body',
  '.wine-detail-body',
  '.pro-paywall-body',
  '.insights-leaders-body',
  '.ranking-onboarding-body',
  '.taste-quiz-body',
].join(', ')

const SPACE = '--offline-sheet-space'

export interface OfflineSheet {
  panel: HTMLElement
  /** Gets the room at its end (index.css, `--offline-sheet-space`). */
  scroller: HTMLElement
}

export function findOfflineSheets(): OfflineSheet[] {
  return Array.from(document.querySelectorAll<HTMLElement>(PANELS), (panel) => ({
    panel,
    scroller: panel.querySelector<HTMLElement>(BODIES) ?? panel,
  }))
}

/**
 * An element's top edge in the viewport, from layout rather than
 * getBoundingClientRect: a sheet slides in with a transform, and measuring it
 * mid-slide would read it as far below the screen. The walk ends at the fixed
 * backdrop, which only fades, so its own box can be read (inside a page with a
 * transform or filter it doesn't start at the top). The taste quiz is itself
 * the fixed box and slides, but always covers the screen.
 */
function layoutTop(el: HTMLElement, panel: HTMLElement): number {
  let top = 0
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) {
    if (node !== el) top += node.clientTop
    if (getComputedStyle(node).position === 'fixed') return node === panel ? top : top + node.getBoundingClientRect().top
    top += node.offsetTop
  }
  return top
}

function contentEnd({ panel, scroller: el }: OfflineSheet): number {
  const style = getComputedStyle(el)
  const end = layoutTop(el, panel) + el.offsetHeight - (parseFloat(style.paddingBottom) || 0) - (parseFloat(style.borderBottomWidth) || 0)
  // On a wide screen the backdrop scrolls, not the sheet: its end then comes
  // to rest at the bottom of the screen at the lowest.
  return Math.min(end, window.innerHeight)
}

/** The top of what stays pinned under the scroll area, or null. */
function pinnedFooterTop({ panel, scroller }: OfflineSheet): number | null {
  if (scroller === panel) return null
  for (let next = scroller.nextElementSibling; next; next = next.nextElementSibling) {
    if (!(next instanceof HTMLElement) || next.offsetHeight === 0) continue
    // A dialog rendered inside the sheet, not part of its layout.
    if (getComputedStyle(next).position === 'fixed') continue
    return layoutTop(next, panel)
  }
  return null
}

function stackOrder({ panel }: OfflineSheet): number {
  for (let node: HTMLElement | null = panel; node; node = node.parentElement) {
    const z = Number.parseInt(getComputedStyle(node).zIndex, 10)
    if (Number.isFinite(z)) return z
  }
  return 0
}

function layoutWith(sheet: OfflineSheet, space: number): OfflineSheetLayout {
  sheet.scroller.style.setProperty(SPACE, `${space}px`)
  return {
    contentEnd: contentEnd(sheet),
    footerTop: pinnedFooterTop(sheet),
    sheetBottom: layoutTop(sheet.panel, sheet.panel) + sheet.panel.offsetHeight,
  }
}

/** Sets the room at the end of a sheet, keeping its scroll position. Returns the banner's lift. */
function fitSheet(sheet: OfflineSheet, rest: OfflineBannerRest, hasFooter: boolean): number {
  const { scroller } = sheet
  const scrollTop = scroller.scrollTop
  const { space, lift } = solveOfflineSheet((room) => {
    const layout = layoutWith(sheet, room)
    return hasFooter ? layout : { ...layout, footerTop: null }
  }, rest)
  scroller.style.setProperty(SPACE, `${space}px`)
  if (scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop
  return lift
}

/**
 * Makes room for the banner in every open sheet. The one on top decides how
 * far the banner rises; the returned lift is in px.
 */
export function fitOfflineSheets(sheets: OfflineSheet[], rest: OfflineBannerRest): number {
  let top: OfflineSheet | null = null
  for (const sheet of sheets) if (!top || stackOrder(sheet) >= stackOrder(top)) top = sheet
  if (!top) return 0
  const lift = fitSheet(top, rest, true)
  const raised = { top: rest.top - lift, bottom: rest.bottom - lift }
  for (const sheet of sheets) if (sheet !== top) fitSheet(sheet, raised, false)
  return lift
}

export function clearOfflineSheetSpace({ scroller }: OfflineSheet): void {
  scroller.style.removeProperty(SPACE)
}
