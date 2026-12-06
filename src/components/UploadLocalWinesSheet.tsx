interface Props {
  /** Every wine saved on this device, tried and wishlist. */
  total: number
  /** How many of them would fit in a free account. */
  fitsFree: number
  pro: boolean
  busy?: boolean
  onUpload: () => void
  onUpgrade: () => void
  onDismiss: () => void
}

/**
 * Offered once someone signs in to an empty account while wines are saved on
 * this device. Says up front when a free account holds fewer than they have.
 */
export function UploadLocalWinesSheet({ total, fitsFree, pro, busy = false, onUpload, onUpgrade, onDismiss }: Props) {
  const overCap = !pro && fitsFree < total
  const plural = (n: number) => `${n} wine${n === 1 ? '' : 's'}`

  return (
    <div
      className="rank-reveal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onDismiss()
      }}
    >
      <div className="rank-reveal-panel" role="dialog" aria-modal="true" aria-labelledby="upload-local-title">
        <div className="share-sheet-grab" aria-hidden="true" />
        <h2 id="upload-local-title" className="rank-reveal-title">
          Bring your wines with you?
        </h2>
        <p className="rank-reveal-lead">
          {overCap
            ? `You have ${plural(total)} on this device. A free account holds ${fitsFree}, so we'll bring those now. Go Pro to bring all ${total}.`
            : `You have ${plural(total)} on this device. Add ${total === 1 ? 'it' : 'them'} to your account so ${total === 1 ? "it's" : "they're"} backed up and on every device you sign in to.`}
        </p>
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
        <button type="button" className="link-btn rank-reveal-done" disabled={busy} onClick={onDismiss}>
          Not now
        </button>
      </div>
    </div>
  )
}
