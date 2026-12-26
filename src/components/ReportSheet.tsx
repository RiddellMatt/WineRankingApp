import { useEffect, useState, type FormEvent } from 'react'
import { useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { lockAppScroll } from '../lib/lockAppScroll'
import { REPORT_REASONS, submitReport, type ReportReason } from '../lib/reportsDb'
import { IconEllipsis } from './icons/UiIcons'
import { CloseButton } from './CloseButton'

interface Props {
  targetUserId: string
  targetName: string
  wineId?: string
  onClose: () => void
}

export function ReportControl({
  targetUserId,
  targetName,
  wineId,
  variant = 'text',
}: {
  targetUserId: string
  targetName: string
  wineId?: string
  /** icon: a quiet "more" button for rows that already have a main action. */
  variant?: 'text' | 'icon'
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={variant === 'icon' ? 'icon-btn report-icon-btn' : 'link-btn'}
        aria-label={variant === 'icon' ? `Report ${targetName}` : undefined}
        title={variant === 'icon' ? 'Report' : undefined}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
      >
        {variant === 'icon' ? <IconEllipsis /> : 'Report'}
      </button>
      {open && (
        <ReportSheet
          targetUserId={targetUserId}
          targetName={targetName}
          wineId={wineId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function ReportSheet({ targetUserId, targetName, wineId, onClose }: Props) {
  const exit = useDialogExit(onClose)
  const [reason, setReason] = useState<ReportReason | ''>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  useTabTap({
    close: onClose,
    slideClose: exit.close,
    busy: () => busy,
    unsaved: () => !exit.closingClass && !sent && note.trim() !== '',
  })

  useEffect(() => lockAppScroll(), [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!reason) {
      setError('Choose a reason.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await submitReport({ targetUserId, wineId, reason, note })
      setSent(true)
    } catch (err) {
      setError(String((err as Error).message ?? err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={`modal-backdrop${exit.closingClass}`}
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && exit.close()}
    >
      <div className="modal report-sheet" role="dialog" aria-labelledby="report-sheet-title">
        <div className="modal-header">
          <h2 id="report-sheet-title">Report {targetName}</h2>
          <CloseButton onClick={exit.close} />
        </div>
        {sent ? (
          <>
            <p>Thanks. We’ll review this report.</p>
            <div className="modal-actions">
              <button type="button" className="btn primary" onClick={exit.close}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <fieldset className="report-reasons">
              <legend>Why are you reporting this?</legend>
              {REPORT_REASONS.map((item) => (
                <label key={item.id}>
                  <input
                    type="radio"
                    name="report-reason"
                    value={item.id}
                    checked={reason === item.id}
                    onChange={() => {
                      setReason(item.id)
                      setError('')
                    }}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>
            <label className="report-note">
              <span>Note, optional</span>
              <textarea
                value={note}
                maxLength={500}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What should we look at?"
              />
            </label>
            {error && <p className="form-error">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={exit.close} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={busy || !reason}>
                {busy ? 'Sending…' : 'Submit report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
