import { useEffect, useRef, type RefObject } from 'react'
import { IconChevron } from './icons/UiIcons'

/**
 * A way to the plans when the whole Pro sheet scrolls and they are below the
 * screen, where nothing else would say there is more (#416). It takes no room,
 * paints nothing outside its own strip, and only shows while the first price is
 * below where it sits (above the tab bar, and above the offline pill, in
 * index.css) and can't be read under the pill either.
 */
/**
 * True when the price is below the strip's edge and not in plain view there.
 * Offline the strip sits above the pill, and a price can show whole between the
 * pill and the tab bar.
 */
function priceHidden(panel: HTMLElement, cue: HTMLElement, price: DOMRect, edge: number): boolean {
  if (price.bottom <= edge + 0.5) return false
  const barTop = panel.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(cue).scrollMarginBottom) || 0)
  if (price.bottom > barTop + 0.5) return true
  const pill = document.querySelector('.offline-banner')?.getBoundingClientRect()
  return !!pill && price.top < pill.bottom && price.bottom > pill.top
}

export function PlansCue({
  panelRef,
  plansRef,
}: {
  panelRef: RefObject<HTMLDivElement | null>
  plansRef: RefObject<HTMLDivElement | null>
}) {
  const cueRef = useRef<HTMLDivElement>(null)

  // Every render can move the plans; so can a scroll, a resize, or the sheet
  // being unpinned or given room for the offline pill.
  useEffect(() => {
    const panel = panelRef.current
    const cue = cueRef.current
    if (!panel || !cue) return
    const check = () => {
      const price = plansRef.current?.querySelector('.pro-paywall-plan-price')
      const edge = panel.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(cue).bottom) || 0)
      cue.classList.toggle('is-below', !!price && priceHidden(panel, cue, price.getBoundingClientRect(), edge))
    }
    check()
    panel.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    for (const part of [panel, ...panel.children]) sizes?.observe(part)
    const attributes = new MutationObserver(check)
    attributes.observe(panel, { attributes: true, attributeFilter: ['class', 'style'] })
    return () => {
      panel.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
      sizes?.disconnect()
      attributes.disconnect()
    }
  })

  function showPlans() {
    const panel = panelRef.current
    const plans = plansRef.current
    const header = panel?.querySelector('.modal-header')
    if (!panel || !plans || !header) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    // Focus first: the cue hides once the plans show, and would take focus with it.
    plans.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    panel.scrollBy({
      top: plans.getBoundingClientRect().top - header.getBoundingClientRect().bottom - 8,
      behavior: reduced ? 'auto' : 'smooth',
    })
  }

  return (
    <div ref={cueRef} className="pro-paywall-cue">
      <button type="button" aria-label="Go to plans" onClick={showPlans}>
        <span aria-hidden="true">
          <IconChevron size={20} />
        </span>
      </button>
    </div>
  )
}
