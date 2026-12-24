import { offlineBannerSpacePx } from './offlineBannerSpace'

/** Between the offer and a toast or the offline pill above it, in px. */
const STACK_GAP_PX = 8

/** Writes only what changed, so an observer of <html> never calls itself. */
function setVar(name: string, value: string): void {
  const { style } = document.documentElement
  if (style.getPropertyValue(name) !== value) style.setProperty(name, value)
}

/**
 * Keeps clear of an offer that floats over the page (`.floating-offer`): toasts
 * and the offline pill rest above it, and the scroll area ends with room to
 * scroll the last card clear. Returns the function that lets both rest again;
 * the room stays until `dropOfferRoom`, so the page doesn't jump for someone at
 * its end.
 */
export function makeRoomForOffer(offer: HTMLElement): () => void {
  const root = document.documentElement
  const measure = () => {
    const { top, height } = offer.getBoundingClientRect()
    setVar('--floating-offer-top', `${Math.ceil(window.innerHeight - top) + STACK_GAP_PX}px`)
    const content = offer.closest('.content')
    // Behind an open sheet the page can't scroll: what was measured before still holds.
    if (!content || root.classList.contains('app-scroll-locked')) return
    const inner = content.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(content).paddingBottom) || 0)
    const space = offlineBannerSpacePx({ bannerTop: top, bannerHeight: height, scrollAreaInnerBottom: inner })
    setVar('--offer-room', `${space}px`)
  }
  measure()
  // FeedbackHost measures the pill again when a class changes, so the variables go first.
  root.classList.add('has-floating-offer', 'has-offer-room')
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  resized?.observe(offer)
  // The ad banner comes and goes through <html>'s classes and variables.
  const chrome = new MutationObserver(measure)
  chrome.observe(root, { attributes: true, attributeFilter: ['class', 'style'] })
  window.addEventListener('resize', measure)
  return () => {
    resized?.disconnect()
    chrome.disconnect()
    window.removeEventListener('resize', measure)
    root.style.removeProperty('--floating-offer-top')
    root.classList.remove('has-floating-offer')
  }
}

export function dropOfferRoom(): void {
  document.documentElement.classList.remove('has-offer-room')
  document.documentElement.style.removeProperty('--offer-room')
}
