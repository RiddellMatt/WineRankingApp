import { useRef, useState } from 'react'
import type { Wine } from '../types'
import { track } from '../lib/analytics'
import { formatScoreOutOf } from '../lib/scoreScale'
import {
  IMPORT_ERROR_MESSAGES,
  IMPORT_SOURCE_LABELS,
  decodeImportBytes,
  parseWineImport,
  splitImportForPlan,
  topImportedWines,
  type ImportPreview,
} from '../lib/wineImport'

interface Props {
  existing: readonly Wine[]
  pro: boolean
  /** Tasted wines a free account still has room for; null when there is no cap. */
  freeSlots: number | null
  /** Whether wines that don't fit yet can be kept until the account goes Pro. */
  canHoldBack: boolean
  onImport: (now: Wine[], later: Wine[], preview: ImportPreview) => Promise<void>
  onUpgrade: () => void
  onClose: () => void
}

type Step = 'pick' | 'preview' | 'saving' | 'done'

const plural = (n: number, word = 'wine') => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

/**
 * Bring a tasting history in from Vivino, CellarTracker or a spreadsheet.
 * Free accounts keep their best-rated wines now; the rest wait for Pro.
 */
export function ImportHistorySheet({ existing, pro, freeSlots, canHoldBack, onImport, onUpgrade, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [result, setResult] = useState<{ added: number; later: number } | null>(null)

  async function readFile(file: File) {
    setError(null)
    if (file.size > 20 * 1024 * 1024) {
      setError('That file is too big. Exports are usually well under 20 MB.')
      track({ name: 'history_import_failed', props: { reason: 'too_big' } })
      return
    }
    try {
      const text = decodeImportBytes(new Uint8Array(await file.arrayBuffer()))
      const parsed = parseWineImport(text, existing)
      if (!parsed.ok) {
        setError(IMPORT_ERROR_MESSAGES[parsed.error])
        track({ name: 'history_import_failed', props: { reason: parsed.error } })
        return
      }
      setPreview(parsed.preview)
      setStep('preview')
      track({
        name: 'history_import_previewed',
        props: {
          source: parsed.preview.source,
          wines: parsed.preview.wines.length,
          unrated: parsed.preview.unrated,
          duplicates: parsed.preview.duplicates,
        },
      })
    } catch {
      setError("We couldn't read that file.")
      track({ name: 'history_import_failed', props: { reason: 'unreadable' } })
    }
  }

  const split = preview ? splitImportForPlan(preview.wines, pro ? null : freeSlots) : null

  async function confirm() {
    if (!preview || !split) return
    setStep('saving')
    setError(null)
    const later = canHoldBack ? split.later : []
    try {
      await onImport(split.now, later, preview)
      setResult({ added: split.now.length, later: later.length })
      setStep('done')
    } catch (e) {
      setError(`Could not import your wines: ${(e as Error).message}`)
      setStep('preview')
    }
  }

  const busy = step === 'saving'
  const sourceLabel = preview ? IMPORT_SOURCE_LABELS[preview.source] : ''

  return (
    <div
      className="rank-reveal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="rank-reveal-panel import-sheet" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <div className="share-sheet-grab" aria-hidden="true" />

        {step === 'pick' && (
          <>
            <h2 id="import-title" className="rank-reveal-title">
              Import your wines
            </h2>
            <p className="rank-reveal-lead">
              Bring the wines you've rated in another app, and they'll be ranked in your cellar. Wines
              without your own rating are left out.
            </p>
            <div className="import-sources">
              <details className="import-source">
                <summary>From Vivino</summary>
                <ol>
                  <li>Ask Vivino for a copy of your data. It's in your account's privacy settings.</li>
                  <li>Vivino emails you a zip file. Open it on this device.</li>
                  <li>
                    Choose <strong>full_wine_list.csv</strong> below.
                  </li>
                </ol>
              </details>
              <details className="import-source">
                <summary>From CellarTracker</summary>
                <ol>
                  <li>Sign in on the CellarTracker website (the export isn't in their app).</li>
                  <li>
                    Export <strong>your tasting notes</strong> as <strong>CSV</strong>, and save the file.
                  </li>
                  <li>Choose that file below.</li>
                </ol>
              </details>
              <details className="import-source">
                <summary>From a spreadsheet</summary>
                <p>
                  Save it as CSV with a header row. It needs a wine name column and a rating column
                  (out of 5, 10 or 100). Producer, vintage, grape, region, date and notes are used if
                  they're there.
                </p>
              </details>
            </div>
            {error && (
              <p className="import-error" role="alert">
                {error}
              </p>
            )}
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void readFile(file)
                e.target.value = ''
              }}
            />
            <div className="rank-reveal-actions">
              <button type="button" className="btn primary upload-local-single" onClick={() => inputRef.current?.click()}>
                Choose file
              </button>
            </div>
            <button type="button" className="link-btn rank-reveal-done" onClick={onClose}>
              Cancel
            </button>
          </>
        )}

        {(step === 'preview' || step === 'saving') && preview && split && (
          <>
            <h2 id="import-title" className="rank-reveal-title">
              {preview.wines.length > 0
                ? `${plural(preview.wines.length)} from ${sourceLabel}`
                : `Nothing new in ${sourceLabel}`}
            </h2>
            {preview.wines.length > 0 && (
              <ul className="import-top" aria-label="Your top rated">
                {topImportedWines(preview.wines).map((wine) => (
                  <li key={wine.id}>
                    <span className="import-top-name">
                      {[wine.winery, wine.name].filter(Boolean).join(' ')}
                      {wine.vintage ? ` ${wine.vintage}` : ''}
                    </span>
                    <span className="import-top-score">{formatScoreOutOf(wine.ratingEnjoyment)}</span>
                  </li>
                ))}
              </ul>
            )}
            <ImportSkipped preview={preview} />
            {split.later.length > 0 && (
              <p className="rank-reveal-lead">
                {split.now.length > 0
                  ? `Your free cellar has room for ${split.now.length} more, so we'll add your ${split.now.length} best-rated now.`
                  : 'Your free cellar is full.'}{' '}
                {canHoldBack
                  ? `The other ${split.later.length.toLocaleString()} stay on this device and go in as soon as you go Pro.`
                  : `Go Pro to import all ${preview.wines.length.toLocaleString()}.`}
              </p>
            )}
            {error && (
              <p className="import-error" role="alert">
                {error}
              </p>
            )}
            <div className="rank-reveal-actions">
              {split.later.length > 0 ? (
                <>
                  <button type="button" className="btn primary" disabled={busy} onClick={onUpgrade}>
                    Go Pro, import all
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={busy || (split.now.length === 0 && !canHoldBack)}
                    onClick={() => void confirm()}
                  >
                    {busy ? 'Importing…' : split.now.length > 0 ? `Import ${split.now.length}` : 'Keep for later'}
                  </button>
                </>
              ) : preview.wines.length > 0 ? (
                <button
                  type="button"
                  className="btn primary upload-local-single"
                  disabled={busy}
                  onClick={() => void confirm()}
                >
                  {busy ? 'Importing…' : `Import ${plural(preview.wines.length)}`}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className="link-btn rank-reveal-done"
              disabled={busy}
              onClick={() => {
                setPreview(null)
                setStep('pick')
              }}
            >
              Choose a different file
            </button>
          </>
        )}

        {step === 'done' && result && (
          <>
            <h2 id="import-title" className="rank-reveal-title">
              {result.added > 0 ? `Added ${plural(result.added)}` : 'Saved for later'}
            </h2>
            <p className="rank-reveal-lead">
              {result.added > 0 ? 'They are ranked in your cellar now. ' : ''}
              {result.later > 0
                ? `${plural(result.later)} will go in when you go Pro.`
                : 'Taste details are filled in from each grape. You can fine-tune any of them.'}
            </p>
            <div className="rank-reveal-actions">
              {result.later > 0 && (
                <button type="button" className="btn primary" onClick={onUpgrade}>
                  Go Pro
                </button>
              )}
              <button
                type="button"
                className={`btn ${result.later > 0 ? 'ghost' : 'primary upload-local-single'}`}
                onClick={onClose}
              >
                See my cellar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function ImportSkipped({ preview }: { preview: ImportPreview }) {
  const parts: string[] = []
  if (preview.duplicates > 0) parts.push(`${plural(preview.duplicates)} already in your cellar`)
  if (preview.unrated > 0) parts.push(`${plural(preview.unrated)} without your rating`)
  if (preview.notesRemoved > 0) {
    parts.push(`${preview.notesRemoved === 1 ? 'a note' : `${preview.notesRemoved} notes`} with words we don't allow`)
  }
  if (parts.length === 0) return null
  return <p className="import-skipped">Left out: {parts.join(', ')}.</p>
}
