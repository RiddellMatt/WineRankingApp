import { useEffect, useState, type FormEvent } from 'react'
import { askDiscard, useTabTap } from '../lib/tabTap'
import { useDialogExit } from '../lib/useSheetDismiss'
import { lockAppScroll } from '../lib/lockAppScroll'
import { REPORT_REASONS, submitReport, type ReportReason } from '../lib/reportsDb'
import { CloseButton } from './CloseButton'

interface Props {
  targetUserId: string
  targetName: string
  wineId?: string
  onClose: () => void
}

export function ReportSheet({ targetUserId, targetName, wineId, onClose }: Props) {
  const exit = useDialogExit(onClose)
  const [reason, setReason] = useState<ReportReason | ''>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const unsaved = () => !exit.closingClass && !sent && note.trim() !== ''
  useTabTap({ close: onClose, slideClose: exit.close, busy: () => busy, unsaved })

  /** Close, Cancel, Done or a tap outside. A report on its way may never be answered, so nothing asks then (#696). */
  async function leave() {
    if (!busy && unsaved() && !(await askDiscard())) return
    exit.close()
  }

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
      onClick={(event) => event.target === event.currentTarget && void leave()}
    >
      <div className="modal report-sheet" role="dialog" aria-labelledby="report-sheet-title">
        <div className="modal-header">
          <h2 id="report-sheet-title">Report {targetName}</h2>
          <CloseButton onClick={() => void leave()} />
        </div>
        {sent ? (
          <>
            <p>Thanks. We’ll review this report.</p>
            <div className="modal-actions">
              <button type="button" className="btn primary" onClick={() => void leave()}>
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
              <button type="button" className="btn ghost" onClick={() => void leave()} disabled={busy}>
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
