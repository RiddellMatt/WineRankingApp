import { footerStaysPinned } from './sheetFooterPin'

/** Gap kept between the end of a scroll area and the offline banner, in px. */
export const OFFLINE_BANNER_GAP_PX = 12

export interface OfflineBannerGeometry {
  /** The banner's top edge, from the top of the viewport. */
  bannerTop: number
  /** The banner's height; it grows with Dynamic Type and wraps on small phones. */
  bannerHeight: number
  /**
   * Where the scroll area's content ends, from the top of the viewport: its
   * bottom edge less the bottom padding it already keeps for the tab bar.
   * Null when the page itself scrolls rather than `.content`.
   */
  scrollAreaInnerBottom: number | null
}

/**
 * Room to add at the end of a scroll area while the offline banner shows, so
 * the last card or link can scroll clear of it (#335). The banner floats a
 * fixed distance above the bottom, but each shell (web tab bar, the iOS
 * system tab bar) keeps different padding, so this measures what is still
 * covered rather than assuming the banner's height is enough.
 */
export function offlineBannerSpacePx({ bannerTop, bannerHeight, scrollAreaInnerBottom }: OfflineBannerGeometry): number {
  if (!Number.isFinite(bannerHeight) || bannerHeight <= 0) return 0
  if (scrollAreaInnerBottom == null || !Number.isFinite(scrollAreaInnerBottom) || !Number.isFinite(bannerTop)) {
    return Math.ceil(bannerHeight) + OFFLINE_BANNER_GAP_PX
  }
  return Math.max(0, Math.ceil(scrollAreaInnerBottom - bannerTop) + OFFLINE_BANNER_GAP_PX)
}

/** The class a sheet puts on <html> to scroll-lock `.content` (lockAppScroll.ts). */
const SCROLL_LOCK_CLASS = 'app-scroll-locked'
/** The class App.tsx puts on <html> while the guide card shows. */
const GUIDE_CLASS = 'user-guide-open'

/**
 * False while a sheet scroll-locks `.content`: it then reads as overflow
 * hidden, so a measurement would take the page-scroll fallback and keep it
 * after the sheet closes (#335). Also false while the guide shows: the banner
 * is then at the top of the screen, not where the page has to clear it (#412).
 */
export function isOfflineSpaceMeasurable(rootClasses: { contains(name: string): boolean }): boolean {
  return !rootClasses.contains(SCROLL_LOCK_CLASS) && !rootClasses.contains(GUIDE_CLASS)
}

/** Gap between a raised banner and the pinned footer under it, in px. */
export const OFFLINE_FOOTER_GAP_PX = 8

/**
 * The least of a sheet's scroll area that stays visible above a raised banner,
 * in px, for a sheet that doesn't say what must show (`keep`): room for a
 * header and its close button, which end about 53px down at 160% text, and a gap.
 */
export const OFFLINE_MIN_CONTENT_PX = 64

/** A sheet's layout, in px from the top of the viewport, for a given amount of room. */
export interface OfflineSheetLayout {
  /** Where the scroll area starts. */
  contentTop: number
  /** True when the content doesn't all fit, so the scroll area scrolls. */
  scrolls: boolean
  /** Where the scroll area's content box ends, the added room included. */
  contentEnd: number
  /** The top of what stays pinned under the scroll area; null when nothing does. */
  footerTop: number | null
  /** The sheet's bottom edge. */
  sheetBottom: number
  /** How much of the scroll area must show without scrolling (sheetFooterPin.ts). */
  keep?: number
}

/** The banner's resting place, in px from the top of the viewport. */
export interface OfflineBannerRest {
  top: number
  bottom: number
}

/**
 * How far to raise the banner so it sits above a sheet's pinned footer (#390).
 * Zero when they don't meet: the footer starts below the banner, or the whole
 * sheet ends above it.
 */
export function offlineBannerLiftPx({ footerTop, sheetBottom }: Pick<OfflineSheetLayout, 'footerTop' | 'sheetBottom'>, rest: OfflineBannerRest): number {
  if (footerTop == null || sheetBottom <= rest.top) return 0
  return Math.max(0, Math.ceil(rest.bottom + OFFLINE_FOOTER_GAP_PX - footerTop))
}

/** Room for a sheet to grow taller than any screen, to read its full height. */
const FULL_HEIGHT_PX = 10_000
const MAX_PASSES = 10

/**
 * The room to add at the end of a sheet's scroll area, and the banner's lift,
 * so the last field scrolls clear of the banner and the banner stays off the
 * pinned footer (#390).
 *
 * `measure` lays the sheet out with the given room. A sheet that isn't full
 * height grows with the room, which can move its content and footer down
 * (dialogs hang from the top or sit in the middle), so this repeats until the
 * room is enough. A dialog hanging from the top only settles once it is as
 * tall as it can be, so that is the fallback.
 *
 * `unpin` says the footer is too tall for the banner to sit above it: raised,
 * it would cover the header or leave the screen. The footer should then scroll
 * with the rest of the sheet and the banner stay where it is.
 */
export function solveOfflineSheet(
  measure: (space: number) => OfflineSheetLayout,
  rest: OfflineBannerRest,
): { space: number; lift: number; unpin: boolean } {
  const need = (layout: OfflineSheetLayout) => {
    const lift = offlineBannerLiftPx(layout, rest)
    return {
      lift,
      // A short sheet that shows all it has isn't squeezed, however little that is.
      unpin: lift > 0 && layout.scrolls && !footerStaysPinned(rest.top - lift - layout.contentTop, layout.keep ?? OFFLINE_MIN_CONTENT_PX),
      space: Math.max(0, Math.ceil(layout.contentEnd - (rest.top - lift - OFFLINE_BANNER_GAP_PX))),
    }
  }
  let space = 0
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const next = need(measure(space))
    if (next.space <= space) return { ...next, space }
    space = next.space
  }
  return need(measure(FULL_HEIGHT_PX))
}
