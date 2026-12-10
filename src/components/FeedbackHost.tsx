import { useEffect, useRef, useState } from 'react'
import { setFeedbackListener, type ConfirmRequest, type ToastRequest } from '../lib/feedback'
import { useOnline } from '../lib/useOnline'

const TOAST_MS = 4500

/** Draws toasts, confirm sheets and the offline banner for the whole app. */
export function FeedbackHost() {
  const [toast, setToast] = useState<ToastRequest | null>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const online = useOnline()

  useEffect(() => {
    setFeedbackListener({
      toast: (next) => {
        window.clearTimeout(timer.current)
        setToast(next)
        timer.current = window.setTimeout(() => setToast(null), TOAST_MS)
      },
      confirm: (next) => {
        setConfirm((current) => {
          current?.resolve(false)
          return next
        })
      },
    })
    return () => {
      setFeedbackListener(null)
      window.clearTimeout(timer.current)
    }
  }, [])

  useEffect(() => {
    if (!confirm) return
    confirmButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') answer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirm])

  function answer(ok: boolean) {
    setConfirm((current) => {
      current?.resolve(ok)
      return null
    })
  }

  return (
    <>
      {!online && (
        <div className="offline-banner" role="status">
          You're offline. Some things won't load or save until you reconnect.
        </div>
      )}

      <div className="toast-region" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
            <span>{toast.message}</span>
            <button type="button" className="toast-dismiss" aria-label="Dismiss" onClick={() => setToast(null)}>
              OK
            </button>
          </div>
        )}
      </div>

      {confirm && (
        <div className="modal-backdrop confirm-sheet-backdrop" role="presentation" onClick={(e) => e.target === e.currentTarget && answer(false)}>
          <div
            className="confirm-sheet"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-sheet-title"
            aria-describedby={confirm.message ? 'confirm-sheet-message' : undefined}
          >
            <div className="confirm-sheet-copy">
              <h2 id="confirm-sheet-title">{confirm.title}</h2>
              {confirm.message && <p id="confirm-sheet-message">{confirm.message}</p>}
            </div>
            <button
              ref={confirmButton}
              type="button"
              className={`confirm-sheet-btn${confirm.destructive ? ' is-destructive' : ''}`}
              onClick={() => answer(true)}
            >
              {confirm.confirmLabel}
            </button>
            <button type="button" className="confirm-sheet-btn confirm-sheet-cancel" onClick={() => answer(false)}>
              {confirm.cancelLabel}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
