import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Where the page scrolls: the nearest scrolling parent, or the page itself. */
function scrollerOf(element: Element): Element {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) return parent
  }
  return document.scrollingElement ?? document.documentElement
}

/** How far an element pushes down what comes after it, gaps and all. */
function pushOf(element: Element): number {
  const box = element.getBoundingClientRect()
  let next = element.nextElementSibling
  // Nothing out of the flow, such as text for screen readers only.
  while (next && /absolute|fixed/.test(getComputedStyle(next).position)) next = next.nextElementSibling
  return next ? next.getBoundingClientRect().top - box.top : box.height
}

/**
 * Keeps what is being read in place when this element, above it, comes, goes or
 * changes height (#452). Chromium does it by itself; the web view on an iPhone
 * doesn't.
 */
export function useKeepPlace(ref: RefObject<HTMLElement | null>): void {
  const pushed = useRef(0)
  const follow = (gone: boolean) => {
    const element = ref.current
    if (!element || CSS.supports('overflow-anchor', 'auto')) return
    const push = gone ? 0 : pushOf(element)
    const change = push - pushed.current
    pushed.current = push
    const scroller = scrollerOf(element)
    const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top
    // Only when it is above the part on screen.
    if (change !== 0 && scroller.scrollTop > 0 && element.getBoundingClientRect().top < top) scroller.scrollTop += change
  }
  useLayoutEffect(() => follow(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => follow(true), [])
}
