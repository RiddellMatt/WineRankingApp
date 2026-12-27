import { offlineBannerLiftPx, type OfflineBannerRest } from './offlineBannerSpace'
import { findOfflineSheets, layoutTop, stackOrder, type OfflineSheet } from './offlineSheetSpace'

/** Pinned buttons a toast must not cover (#406). */
const TOAST_CLEAR_FOOTERS = [
  '.share-sheet-secondary',
  '.ai-consent-footer',
  '.rank-reveal-footer',
  '.shop-age-gate > .modal-actions',
  '.wine-detail-footer',
  '.taste-quiz-footer',
].join(', ')

/**
 * How far to raise a toast from `rest` so it sits above the top sheet's pinned
 * buttons, in px. Offline it rests on the banner, which only rises for buttons
 * the banner itself would cover, so the toast may still need to go further.
 */
export function toastLiftOverSheet(rest: OfflineBannerRest): number {
  let top: OfflineSheet | null = null
  for (const sheet of findOfflineSheets()) if (!top || stackOrder(sheet) >= stackOrder(top)) top = sheet
  const panel = top?.panel
  const footer = panel && Array.from(panel.children).find((child) => child.matches(TOAST_CLEAR_FOOTERS))
  if (!top || !(footer instanceof HTMLElement)) return 0
  // The whole sheet scrolls, buttons included: nothing is pinned.
  if (top.panel.scrollHeight > top.panel.clientHeight + 1) return 0
  const footerTop = layoutTop(footer, top.panel)
  const sheetBottom = layoutTop(top.panel, top.panel) + top.panel.offsetHeight
  const lift = offlineBannerLiftPx({ footerTop, sheetBottom }, rest)
  // Never off the top of the screen.
  return Math.min(lift, Math.max(0, Math.floor(rest.top)))
}
