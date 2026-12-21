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

/**
 * False while a sheet scroll-locks `.content`: it then reads as overflow
 * hidden, so a measurement would take the page-scroll fallback and keep it
 * after the sheet closes (#335).
 */
export function isOfflineSpaceMeasurable(rootClasses: { contains(name: string): boolean }): boolean {
  return !rootClasses.contains(SCROLL_LOCK_CLASS)
}
