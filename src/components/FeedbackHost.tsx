import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { setFeedbackListener, type ConfirmRequest, type ToastRequest } from '../lib/feedback'
import { isOfflineSpaceMeasurable, offlineBannerSpacePx } from '../lib/offlineBannerSpace'
import {
  clearOfflineSheetSpace,
  findOfflineSheets,
  fitOfflineSheets,
  type OfflineSheet,
} from '../lib/offlineSheetSpace'
import { useOfflineSaid } from '../lib/offlineSaid'
import { useTabTap } from '../lib/tabTap'
import { toastLiftOverSheet } from '../lib/toastLift'
import { useOnline } from '../lib/useOnline'

const TOAST_MS = 4500
/** The toast's exit, matching --dur-fast. */
const TOAST_EXIT_MS = 150

/**
 * Whether the offline pill shows: not next to a message in the page that says
 * the same (#452), unless a sheet or the guide covers that one.
 */
function useOfflinePill(): boolean {
  const online = useOnline()
  const said = useOfflineSaid()
  const [covered, setCovered] = useState(false)
  useLayoutEffect(() => {
    if (online || !said) return
    const look = () => setCovered(findOfflineSheets().length > 0 || document.documentElement.classList.contains('user-guide-open'))
    look()
    const observer = new MutationObserver(look)
    observer.observe(document.body, { childList: true, subtree: true })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [online, said])
  return !online && (!said || covered)
}

/** Draws toasts, confirm sheets and the offline banner for the whole app. */
export function FeedbackHost() {
  const [toast, setToast] = useState<ToastRequest | null>(null)
  const [toastLeaving, setToastLeaving] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const exitTimer = useRef<number | undefined>(undefined)
  const shownToast = useRef<number | null>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const offline = useOfflinePill()
  const offlineBanner = useRef<HTMLDivElement>(null)
  const toastRegion = useRef<HTMLDivElement>(null)

  // While the banner shows, the scroll area ends with room for it (index.css,
  // html.is-offline .content::after), so nothing is stuck underneath, and
  // toasts stack above it by its real height (#335). Open sheets get the same
  // room, and the banner rises above a sheet's pinned footer (#390).
  useLayoutEffect(() => {
    const banner = offlineBanner.current
    if (!offline || !banner) return
    const root = document.documentElement
    let content: HTMLElement | null = null
    let sheets: OfflineSheet[] = []
    const measure = () => {
      // The page's room is for the banner's resting place, not a raised one.
      root.style.setProperty('--offline-banner-lift', '0px')
      root.style.setProperty('--offline-banner-height', `${Math.ceil(banner.offsetHeight)}px`)
      measurePage()
      const lift = fitOfflineSheets(sheets, banner.getBoundingClientRect())
      root.style.setProperty('--offline-banner-lift', `${lift}px`)
    }
    const measurePage = () => {
      // A sheet scroll-locks `.content` (overflow hidden), which would be
      // measured as a page scroll and stick; keep the last value and
      // re-measure when the lock goes (the class observer below).
      if (!isOfflineSpaceMeasurable(root.classList)) return
      const rect = banner.getBoundingClientRect()
      let innerBottom: number | null = null
      if (content) {
        const style = getComputedStyle(content)
        if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
          innerBottom = content.getBoundingClientRect().bottom - (parseFloat(style.paddingBottom) || 0)
        }
      }
      const space = offlineBannerSpacePx({ bannerTop: rect.top, bannerHeight: rect.height, scrollAreaInnerBottom: innerBottom })
      root.style.setProperty('--offline-banner-space', `${space}px`)
    }
    let frame = 0
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      // Next frame: measuring resizes sheets, which the observer would report as a loop.
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    resizeObserver?.observe(banner)
    // On a cold start offline there is no `.content` yet (the Loading screen),
    // and the shell adds its classes (native-ios-tab-bar) later, so follow
    // `.content` as it appears or is replaced.
    const syncContent = () => {
      const next = document.querySelector<HTMLElement>('.content')
      if (next === content) return false
      if (content) resizeObserver?.unobserve(content)
      content = next
      if (content) resizeObserver?.observe(content)
      return true
    }
    const syncSheets = () => {
      const next = findOfflineSheets()
      const same = (a: OfflineSheet, b: OfflineSheet | undefined) => a.panel === b?.panel && a.scroller === b.scroller
      if (next.length === sheets.length && next.every((sheet, i) => same(sheet, sheets[i]))) return false
      for (const { panel, scroller } of sheets) {
        resizeObserver?.unobserve(panel)
        resizeObserver?.unobserve(scroller)
      }
      sheets = next
      for (const { panel, scroller } of sheets) {
        resizeObserver?.observe(panel)
        resizeObserver?.observe(scroller)
      }
      return true
    }
    root.classList.add('is-offline')
    syncContent()
    syncSheets()
    measure()
    // Root classes change the padding the shell keeps (native-ios-tab-bar,
    // app-scroll-locked) without resizing anything we observe.
    const classObserver = new MutationObserver(() => {
      syncContent()
      measure()
    })
    classObserver.observe(root, { attributes: true, attributeFilter: ['class'] })
    const treeObserver = new MutationObserver(() => {
      const contentChanged = syncContent()
      if (syncSheets() || contentChanged) measure()
    })
    treeObserver.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      resizeObserver?.disconnect()
      classObserver.disconnect()
      treeObserver.disconnect()
      window.removeEventListener('resize', measure)
      root.classList.remove('is-offline')
      root.style.removeProperty('--offline-banner-height')
      root.style.removeProperty('--offline-banner-space')
      root.style.removeProperty('--offline-banner-lift')
      sheets.forEach(clearOfflineSheetSpace)
    }
  }, [offline])

  // A toast rises above the open sheet's pinned buttons (#406). Offline this
  // starts from where the banner, placed above, leaves it.
  const toastShown = toast != null
  useLayoutEffect(() => {
    const region = toastRegion.current
    if (!toastShown || !region) return
    const place = () => {
      region.style.removeProperty('margin-bottom')
      const lift = toastLiftOverSheet(region.getBoundingClientRect())
      if (lift > 0) region.style.setProperty('margin-bottom', `${lift}px`)
    }
    let frame = 0
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    place()
    // A sheet can open, close or change size under the toast.
    const tree = new MutationObserver(later)
    tree.observe(document.body, { childList: true, subtree: true })
    // The banner's lift and the tab bar's class change where the toast rests.
    tree.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
    window.addEventListener('resize', later)
    return () => {
      cancelAnimationFrame(frame)
      tree.disconnect()
      window.removeEventListener('resize', later)
      region.style.removeProperty('margin-bottom')
    }
  }, [offline, toastShown])

  useEffect(() => {
    setFeedbackListener({
      toast: (next) => {
        window.clearTimeout(timer.current)
        window.clearTimeout(exitTimer.current)
        setToastLeaving(false)
        shownToast.current = next.id
        setToast(next)
        timer.current = window.setTimeout(hideToast, next.ms ?? TOAST_MS)
      },
      confirm: (next) => {
        setConfirm((current) => {
          current?.resolve(false)
          return next
        })
      },
      withdraw: (id) => {
        setConfirm((current) => {
          if (current?.id !== id) return current
          current.resolve(false)
          setLeaving(current)
          return null
        })
      },
      dismiss: (id) => {
        if (id !== undefined && id !== shownToast.current) return
        window.clearTimeout(timer.current)
        window.clearTimeout(exitTimer.current)
        setToast(null)
      },
    })
    return () => {
      setFeedbackListener(null)
      window.clearTimeout(timer.current)
      window.clearTimeout(exitTimer.current)
    }
    // hideToast only touches refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Slides the toast away (DESIGN.md, Motion), then removes it. */
  function hideToast() {
    window.clearTimeout(timer.current)
    window.clearTimeout(exitTimer.current)
    setToastLeaving(true)
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    exitTimer.current = window.setTimeout(() => {
      setToast(null)
      setToastLeaving(false)
    }, reduced ? 0 : TOAST_EXIT_MS)
  }

  useEffect(() => {
    if (!confirm) return
    ;(confirm.focusCancel ? cancelButton : confirmButton).current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Caught on the way down: the sheet behind listens on the window too, and would ask again (#696).
      event.stopPropagation()
      answer(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirm])

  // The answered sheet stays a moment to slide away (DESIGN.md, Motion);
  // the answer itself goes back at once.
  const [leaving, setLeaving] = useState<ConfirmRequest | null>(null)
  useEffect(() => {
    if (!leaving) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setLeaving(null), reduced ? 0 : 150)
    return () => window.clearTimeout(timer)
  }, [leaving])

  function answer(ok: boolean) {
    setConfirm((current) => {
      current?.resolve(ok)
      if (current) setLeaving(current)
      return null
    })
  }

  useTabTap(confirm && { question: true, close: () => answer(false) })

  const shownConfirm = confirm ?? leaving

  return (
    <>
      {offline && (
        <div ref={offlineBanner} className="offline-banner" role="status">
          You're offline. Some things won't load until you reconnect.
        </div>
      )}

      <div className="toast-region" ref={toastRegion} aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast toast-${toast.tone}${toastLeaving ? ' is-leaving' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
            <span>{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                className="toast-dismiss toast-action"
                onClick={() => {
                  // First, since what it does may say something itself.
                  hideToast()
                  toast.action?.run()
                }}
              >
                {toast.action.label}
              </button>
            ) : (
              <button type="button" className="toast-dismiss" aria-label="Dismiss" onClick={hideToast}>
                OK
              </button>
            )}
          </div>
        )}
      </div>

      {shownConfirm && (
        <div
          className={`modal-backdrop confirm-sheet-backdrop${confirm ? '' : ' is-fading-out'}`}
          role="presentation"
          onClick={(e) => e.target === e.currentTarget && confirm && answer(false)}
        >
          <div
            className="confirm-sheet"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-sheet-title"
            aria-describedby={shownConfirm.message ? 'confirm-sheet-message' : undefined}
          >
            <div className="confirm-sheet-copy">
              <h2 id="confirm-sheet-title">{shownConfirm.title}</h2>
              {shownConfirm.message && <p id="confirm-sheet-message">{shownConfirm.message}</p>}
            </div>
            <button
              ref={confirmButton}
              type="button"
              className={`confirm-sheet-btn${shownConfirm.destructive ? ' is-destructive' : ''}`}
              onClick={() => answer(true)}
            >
              {shownConfirm.confirmLabel}
            </button>
            <button ref={cancelButton} type="button" className="confirm-sheet-btn confirm-sheet-cancel" onClick={() => answer(false)}>
              {shownConfirm.cancelLabel}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
