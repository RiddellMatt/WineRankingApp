import { useRef } from 'react'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'

interface Props {
  /** Every wine saved on this device, tried and wishlist. */
  total: number
  /** How many of them would fit in a free account. */
  fitsFree: number
  pro: boolean
  busy?: boolean
  onUpload: () => void
  onUpgrade: () => void
  /** "Not now": the wines aren't offered again. */
  onDismiss: () => void
  /** Closed without an answer, by a tab tap: they are offered again. */
  onLater: () => void
}

/**
 * Offered once someone signs in to an empty account while wines are saved on
 * this device. Says up front when a free account holds fewer than they have.
 */
export function UploadLocalWinesSheet({ total, fitsFree, pro, busy = false, onUpload, onUpgrade, onDismiss, onLater }: Props) {
  const overCap = !pro && fitsFree < total
  const plural = (n: number) => `${n} wine${n === 1 ? '' : 's'}`
  const later = useRef(false)
  const sheet = useSheetDismiss({ onClose: () => (later.current ? onLater() : onDismiss()), locked: busy })
  useTabTap({
    // Already sliding away after "Not now": that answer counts.
    close: () => (sheet.closing ? onDismiss() : onLater()),
    slideClose: () => {
      later.current = !sheet.closing
      void sheet.close(true)
    },
    busy: () => busy,
  })

  return (
    <div
      className={`rank-reveal-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) void sheet.close()
      }}
    >
      <div
        ref={sheet.sheetRef}
        className="rank-reveal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-local-title"
      >
        <div className="share-sheet-grab" aria-hidden="true" {...sheet.dragHandleProps} />
        <div className="rank-reveal-body">
          <h2 id="upload-local-title" className="rank-reveal-title" {...sheet.dragHandleProps}>
            Bring your wines with you?
          </h2>
          <p className="rank-reveal-lead">
            {overCap
              ? `You have ${plural(total)} on this device. A free account holds ${fitsFree}, so we'll bring those now. Go Pro to bring all ${total}.`
              : `You have ${plural(total)} on this device. Add ${total === 1 ? 'it' : 'them'} to your account so ${total === 1 ? "it's" : "they're"} backed up and on every device you sign in to.`}
          </p>
        </div>
        <div className="rank-reveal-footer">
          <div className="rank-reveal-actions">
            {overCap ? (
              <>
                <button type="button" className="btn primary" disabled={busy} onClick={onUpgrade}>
                  Go Pro, bring all
                </button>
                <button type="button" className="btn ghost" disabled={busy} onClick={onUpload}>
                  Bring {fitsFree}
                </button>
              </>
            ) : (
              <button type="button" className="btn primary upload-local-single" disabled={busy} onClick={onUpload}>
                {busy ? 'Uploading…' : `Add ${plural(total)}`}
              </button>
            )}
          </div>
          <button type="button" className="link-btn rank-reveal-done" disabled={busy} onClick={() => void sheet.close()}>
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
