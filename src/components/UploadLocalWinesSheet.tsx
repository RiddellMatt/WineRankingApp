import { useRef } from 'react'
import { othersWait } from '../lib/heldImport'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'

interface Props {
  /** Every wine saved on this device that the account doesn't have, tried and wishlist. */
  total: number
  /** How many of them this free account has room for. */
  fitsFree: number
  /** The limit they are short of. */
  list: 'cellar' | 'wishlist' | 'account'
  pro: boolean
  /** Offered before: an earlier tap to add them was refused, or nobody knows. */
  again?: 'refused' | 'unanswered'
  /** Closing the sheet, however that is done, ends the offer of some of them. */
  last?: boolean
  busy?: boolean
  onUpload: () => void
  onUpgrade: () => void
  /** "Not now" or "Keep for later". `someWait`: the sheet said that some don't fit. */
  onDismiss: (someWait: boolean) => void
  /** Closed without an answer, by a tab tap: they are offered again. */
  onLater: () => void
}

/**
 * Offered once someone signs in while wines are saved on this device: a guest's,
 * or its own when the account is empty. Says up front when a free account has
 * room for fewer than they have, or for none.
 */
export function UploadLocalWinesSheet({ total, fitsFree, list, pro, again, last = false, busy = false, onUpload, onUpgrade, onDismiss, onLater }: Props) {
  const overCap = !pro && fitsFree < total
  const noRoom = overCap && fitsFree === 0
  const plural = (n: number) => `${n} wine${n === 1 ? '' : 's'}`
  const later = useRef(false)
  const someWait = useRef(overCap)
  const dismiss = () => onDismiss(someWait.current)
  const sheet = useSheetDismiss({ onClose: () => (later.current ? onLater() : dismiss()), locked: busy })
  // What was answered counts, even if the cellar changes while the sheet slides away.
  if (!sheet.closing) someWait.current = overCap
  useTabTap({
    // Already sliding away after "Not now": that answer counts.
    close: () => (sheet.closing ? dismiss() : onLater()),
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
        className="rank-reveal-panel upload-local-sheet"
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
            {again === 'refused' && (total === 1 ? "Your wine wasn't added last time. " : "Your wines weren't added last time. ")}
            {again === 'unanswered' && `We couldn't tell if your ${total === 1 ? 'wine was' : 'wines were'} added last time. `}
            {noRoom
              ? `You have ${plural(total)} on this device. Your free ${list} has no room for ${total === 1 ? 'it' : 'them'}. ${total === 1 ? 'It stays' : 'They stay'} on this device and ${total === 1 ? 'goes' : 'go'} in as soon as you go Pro.`
              : overCap
                ? `You have ${plural(total)} on this device. Your free ${list} has room for ${fitsFree}, so we'll bring ${fitsFree === 1 ? 'that one' : 'those'} now. ${othersWait(total - fitsFree)}`
                : `You have ${plural(total)} on this device. Add ${total === 1 ? 'it' : 'them'} to your account so ${total === 1 ? "it's" : "they're"} backed up and on every device you sign in to.`}
            {last && !noRoom && ` If you close this without adding ${total === 1 ? 'it' : 'them'}, we won't ask again.`}
          </p>
        </div>
        <div className="rank-reveal-footer">
          <div className="rank-reveal-actions">
            {overCap ? (
              <>
                <button type="button" className="btn primary" disabled={busy} onClick={onUpgrade}>
                  Go Pro, bring all
                </button>
                {noRoom ? (
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => void sheet.close()}>
                    Keep for later
                  </button>
                ) : (
                  <button type="button" className="btn ghost" disabled={busy} onClick={onUpload}>
                    Bring {fitsFree}
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="btn primary upload-local-single" disabled={busy} onClick={onUpload}>
                {busy ? 'Uploading…' : `Add ${plural(total)}`}
              </button>
            )}
          </div>
          {!noRoom && (
            <button type="button" className="link-btn rank-reveal-done" disabled={busy} onClick={() => void sheet.close()}>
              Not now
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
