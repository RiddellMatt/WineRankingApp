import { useCallback, useLayoutEffect, type RefObject } from 'react'
import { pinSheetFooter } from './sheetFooterPin'
import { useOnline } from './useOnline'

/**
 * Keeps a sheet's footer pinned only while there is room for it (#416), and
 * decides again whenever something in the sheet or the screen changes size.
 * Offline, FeedbackHost decides instead, with the banner in the sum.
 * Returns the check, for a caller that can't wait for the next frame.
 */
export function useSheetFooterPin(sheetRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>): () => void {
  const online = useOnline()
  const fit = useCallback(() => {
    if (online && sheetRef.current && bodyRef.current) pinSheetFooter(sheetRef.current, bodyRef.current)
  }, [online, sheetRef, bodyRef])
  useLayoutEffect(() => {
    const panel = sheetRef.current
    const body = bodyRef.current
    if (!online || !panel || !body) return
    fit()
    window.addEventListener('resize', fit)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    for (const part of [panel, ...panel.children, ...body.children]) observer?.observe(part)
    return () => {
      window.removeEventListener('resize', fit)
      observer?.disconnect()
    }
  }, [online, fit, sheetRef, bodyRef])
  return fit
}
