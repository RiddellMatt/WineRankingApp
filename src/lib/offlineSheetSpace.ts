import { solveOfflineSheet, type OfflineBannerRest, type OfflineSheetLayout } from './offlineBannerSpace'
import { UNPINNED, keepInViewPx } from './sheetFooterPin'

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
  '.rank-reveal-body',
].join(', ')

const SPACE = '--offline-sheet-space'

/**
 * The last answer for each sheet that says what must show (keepInViewPx), and
 * what it was given for; `pinSheetFooter` keeps the same online. The rows that
 * must show change with the chosen plan (the Pro sheet's trial steps), and
 * choosing must not pin or unpin the footer. So only the screen, the text size,
 * the banner and the heights around the scroll area decide again.
 */
const decided = new WeakMap<HTMLElement, { fits: string; unpin: boolean }>()

/** Read while pinned. None of it changes with the chosen plan. */
function fitsKey({ panel, scroller }: OfflineSheet, rest: OfflineBannerRest): string {
  const around = Array.from(panel.children as HTMLCollectionOf<HTMLElement>, (part) => (part === scroller ? '' : part.offsetHeight))
  return [window.innerWidth, window.innerHeight, rest.top, rest.bottom, getComputedStyle(document.documentElement).fontSize, ...around].join(' ')
}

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

/** What stays pinned under the scroll area, or null. */
function pinnedFooter({ panel, scroller }: OfflineSheet): HTMLElement | null {
  if (scroller === panel) return null
  for (let next = scroller.nextElementSibling; next; next = next.nextElementSibling) {
    if (!(next instanceof HTMLElement) || next.offsetHeight === 0) continue
    // A dialog rendered inside the sheet, not part of its layout.
    if (getComputedStyle(next).position === 'fixed') continue
    return next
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
  const footer = pinnedFooter(sheet)
  return {
    contentTop: Math.max(0, layoutTop(sheet.scroller, sheet.panel)),
    scrolls: sheet.scroller.scrollHeight > sheet.scroller.clientHeight + 1,
    contentEnd: contentEnd(sheet),
    footerTop: footer ? layoutTop(footer, sheet.panel) : null,
    sheetBottom: layoutTop(sheet.panel, sheet.panel) + sheet.panel.offsetHeight,
    keep: keepInViewPx(sheet.scroller) ?? undefined,
  }
}

/**
 * Sets the room at the end of a sheet, keeping its scroll position, except that
 * a sheet whose footer is pinned again goes back to its top. Returns the
 * banner's lift.
 */
function fitSheet(sheet: OfflineSheet, rest: OfflineBannerRest, hasFooter: boolean): number {
  const { panel, scroller } = sheet
  const wasUnpinned = panel.classList.contains(UNPINNED)
  // Unpinned, the panel scrolls; pinned, the body does. Keep whichever it was.
  const panelTop = panel.scrollTop
  const scrollTop = scroller.scrollTop
  panel.classList.remove(UNPINNED)
  if (scroller !== panel) panel.style.removeProperty(SPACE)
  const solve = (target: OfflineSheet, footer: boolean) => {
    const solved = solveOfflineSheet((room) => {
      const layout = layoutWith(target, room)
      return footer ? layout : { ...layout, footerTop: null }
    }, rest)
    target.scroller.style.setProperty(SPACE, `${solved.space}px`)
    return solved
  }
  const fits = hasFooter && keepInViewPx(scroller) != null ? fitsKey(sheet, rest) : null
  const last = decided.get(panel)
  const known = fits != null && last?.fits === fits ? last.unpin : null
  let lift = 0
  let unpin = known === true
  if (!unpin) {
    const solved = solve(sheet, hasFooter)
    lift = solved.lift
    unpin = known ?? solved.unpin
  }
  if (fits != null) decided.set(panel, { fits, unpin })
  if (unpin) {
    panel.classList.add(UNPINNED)
    // Set, not removed: the body would inherit the panel's room.
    scroller.style.setProperty(SPACE, '0px')
    ;({ lift } = solve({ panel, scroller: panel }, false))
  }
  // Pinned again, the panel can't be scrolled by hand, so a position left over
  // from scrolling it whole would keep the close button off screen.
  const repinned = wasUnpinned && !unpin
  const top = repinned ? 0 : panelTop
  if (panel.scrollTop !== top) panel.scrollTop = top
  if (scroller !== panel) {
    const bodyTop = repinned ? 0 : scrollTop
    if (scroller.scrollTop !== bodyTop) scroller.scrollTop = bodyTop
  }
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

export function clearOfflineSheetSpace({ panel, scroller }: OfflineSheet): void {
  decided.delete(panel)
  if (panel.classList.contains(UNPINNED)) {
    panel.classList.remove(UNPINNED)
    panel.scrollTop = 0
    scroller.scrollTop = 0
  }
  panel.style.removeProperty(SPACE)
  scroller.style.removeProperty(SPACE)
}
