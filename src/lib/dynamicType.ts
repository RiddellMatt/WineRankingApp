/**
 * Dynamic Type for the iOS app. Every size in the CSS type scale is in rem,
 * so setting the root font size from the phone's Text Size setting scales
 * the whole app. iOS reports that setting through the -apple-system-body
 * font, which is 17px at the default size.
 */

const IOS_DEFAULT_BODY_PX = 17
const BASE_ROOT_PX = 16
/** Smallest root size: the iOS "xSmall" setting lands just under this. */
export const MIN_ROOT_PX = 14
/** Largest root size (1.5×). Accessibility sizes stop growing here so cards and the tab bar keep their layout. */
export const MAX_ROOT_PX = 24

/** Root font size in px for an iOS body text size in px. */
export function rootFontSizeFor(bodyPx: number): number {
  if (!Number.isFinite(bodyPx) || bodyPx <= 0) return BASE_ROOT_PX
  const scaled = (BASE_ROOT_PX * bodyPx) / IOS_DEFAULT_BODY_PX
  return Math.round(Math.min(MAX_ROOT_PX, Math.max(MIN_ROOT_PX, scaled)) * 100) / 100
}

function readSystemBodyPx(): number {
  const probe = document.createElement('span')
  probe.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden;'
  probe.textContent = 'A'
  document.body.appendChild(probe)
  const px = parseFloat(getComputedStyle(probe).fontSize)
  probe.remove()
  return px
}

/** Sets the root font size from the phone's text size. Call again when the app comes back to the foreground. */
export function applyDynamicType(): void {
  const body = readSystemBodyPx()
  const root = rootFontSizeFor(body)
  if (root === BASE_ROOT_PX) document.documentElement.style.removeProperty('font-size')
  else document.documentElement.style.fontSize = `${root}px`
}
