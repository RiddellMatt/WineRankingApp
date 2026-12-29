import { useLayoutEffect, useRef, useState } from 'react'
import type { Wine } from '../types'
import { track } from '../lib/analytics'
import { formatScoreOutOf } from '../lib/scoreScale'
import { scrollEdgeOf } from '../lib/scrollEdge'
import {
  IMPORT_ERROR_MESSAGES,
  IMPORT_SOURCE_LABELS,
  parseWineTable,
  splitImportForPlan,
  topImportedWines,
  type ColumnChoice,
  type ColumnPick,
  type ImportPreview,
} from '../lib/wineImport'
import { readImportFile } from '../lib/importFile'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'

/** Every format the importer reads by itself, so people pick their export as it came. */
const ACCEPT = [
  '.csv',
  '.tsv',
  '.txt',
  '.xlsx',
  '.zip',
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',')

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

type Step = 'pick' | 'columns' | 'preview' | 'saving' | 'done'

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
  const [reading, setReading] = useState(false)
  // Kept while asking which column is which, so the file isn't read twice.
  const [table, setTable] = useState<string[][] | null>(null)
  const [choice, setChoice] = useState<ColumnChoice | null>(null)
  const [pickedName, setPickedName] = useState<number | null>(null)
  const [pickedRating, setPickedRating] = useState<number | null>(null)

  // At large text the first screen scrolls above its buttons: a fade says there is more to read.
  const bodyRef = useRef<HTMLDivElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (step !== 'pick' || !body) return
    const measure = () => setMoreBelow(scrollEdgeOf(body).moreBelow)
    measure()
    body.addEventListener('scroll', measure, { passive: true })
    // The children too: opening the help can leave the box itself the same size.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    for (const part of [body, ...body.children]) observer?.observe(part)
    return () => {
      body.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [step])

  function fail(reason: string, message: string) {
    setError(message)
    track({ name: 'history_import_failed', props: { reason } })
  }

  function applyTable(rows: string[][], columns?: ColumnPick) {
    const parsed = parseWineTable(rows, existing, { columns })
    if (!parsed.ok) {
      if (parsed.error === 'pick_columns') {
        setTable(rows)
        setChoice(parsed.choice)
        setPickedName(parsed.choice.name)
        setPickedRating(parsed.choice.rating)
        setStep('columns')
        track({ name: 'history_import_failed', props: { reason: 'pick_columns' } })
        return
      }
      fail(parsed.error, IMPORT_ERROR_MESSAGES[parsed.error])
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
  }

  async function readFile(file: File) {
    setError(null)
    if (file.size > 20 * 1024 * 1024) {
      fail('too_big', 'That file is too big. Exports are usually well under 20 MB.')
      return
    }
    setReading(true)
    try {
      const read = await readImportFile(new Uint8Array(await file.arrayBuffer()), file.name)
      if (!read.ok) {
        fail(read.error, IMPORT_ERROR_MESSAGES[read.error])
        return
      }
      applyTable(read.table)
    } catch {
      fail('unreadable', "We couldn't read that file.")
    } finally {
      setReading(false)
    }
  }

  function confirmColumns() {
    if (!table || pickedName == null || pickedRating == null || pickedName === pickedRating) return
    setError(null)
    applyTable(table, { name: pickedName, rating: pickedRating })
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
  const sheet = useSheetDismiss({ onClose, locked: busy })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true), busy: () => busy })
  const closeSheet = () => void sheet.close()
  const sourceLabel = preview ? IMPORT_SOURCE_LABELS[preview.source] : ''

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
        className="rank-reveal-panel import-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
      >
        <div className="share-sheet-grab" aria-hidden="true" {...sheet.dragHandleProps} />

        {step === 'pick' && (
          <>
            <div className="rank-reveal-body" ref={bodyRef}>
              <h2 id="import-title" className="rank-reveal-title">
                Import your wines
              </h2>
              <p className="rank-reveal-lead">
                Use your own spreadsheet, or your export from Vivino or CellarTracker.
              </p>
              {/* Titles the parser knows. Not "Your rating" or "Tasting date": those read as a Vivino or CellarTracker file. */}
              <dl className="import-fields">
                <dt>Each wine needs</dt>
                <dd>Wine name and Rating (out of 5, 10 or 100)</dd>
                <dt>Also read, if you have them</dt>
                <dd>Producer, Vintage, Type, Grape, Region, Country, Date tasted, Place, Notes, Price</dd>
              </dl>
              <p className="import-fields-note">
                In your own spreadsheet, use these as column titles. Wines without a rating are left out.
              </p>
              <details className="import-source import-help">
                <summary>How do I get my file?</summary>
                <ul>
                  <li>
                    <strong>Vivino:</strong> ask for a copy of your data in Vivino's privacy settings, then pick
                    the zip file they email you.
                  </li>
                  <li>
                    <strong>CellarTracker:</strong> on the CellarTracker website, export your tasting notes and
                    pick that file.
                  </li>
                </ul>
              </details>
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void readFile(file)
                  e.target.value = ''
                }}
              />
            </div>
            <div className={`rank-reveal-footer${moreBelow ? ' has-more-above' : ''}`}>
              {/* By the button, so it shows however far the text above is scrolled. */}
              {error && (
                <p className="import-error" role="alert">
                  {error}
                </p>
              )}
              <div className="rank-reveal-actions">
                <button
                  type="button"
                  className="btn primary upload-local-single"
                  disabled={reading}
                  onClick={() => inputRef.current?.click()}
                >
                  {reading ? 'Reading…' : 'Choose file'}
                </button>
              </div>
              <button type="button" className="link-btn rank-reveal-done" onClick={closeSheet}>
                Cancel
              </button>
            </div>
          </>
        )}

        {step === 'columns' && choice && (
          <>
            <h2 id="import-title" className="rank-reveal-title">
              Which columns are which?
            </h2>
            <p className="rank-reveal-lead">
              We couldn't tell from the column titles. Pick the one with the wine and the one with your
              rating.
            </p>
            <ColumnSelect
              label="Wine"
              choice={choice}
              value={pickedName}
              onChange={setPickedName}
            />
            <ColumnSelect
              label="Your rating"
              choice={choice}
              value={pickedRating}
              onChange={setPickedRating}
            />
            {pickedName != null && pickedName === pickedRating && (
              <p className="import-error" role="alert">
                Pick two different columns.
              </p>
            )}
            {error && (
              <p className="import-error" role="alert">
                {error}
              </p>
            )}
            <div className="rank-reveal-actions">
              <button
                type="button"
                className="btn primary upload-local-single"
                disabled={pickedName == null || pickedRating == null || pickedName === pickedRating}
                onClick={confirmColumns}
              >
                Continue
              </button>
            </div>
            <button
              type="button"
              className="link-btn rank-reveal-done"
              onClick={() => {
                setStep('pick')
                setChoice(null)
                setTable(null)
                setError(null)
              }}
            >
              Choose a different file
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
                  ? split.later.length === 1
                    ? 'The other one stays on this device and goes in as soon as you go Pro.'
                    : `The other ${split.later.length.toLocaleString()} stay on this device and go in as soon as you go Pro.`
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
                onClick={closeSheet}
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

function ColumnSelect({
  label,
  choice,
  value,
  onChange,
}: {
  label: string
  choice: ColumnChoice
  value: number | null
  onChange: (index: number | null) => void
}) {
  const examples = value != null ? choice.examples[value] ?? [] : []
  return (
    <label className="import-column">
      <span className="import-column-label">{label}</span>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">Choose a column</option>
        {choice.labels.map((columnLabel, index) => (
          <option key={index} value={index}>
            {columnLabel}
          </option>
        ))}
      </select>
      {examples.length > 0 && <span className="import-column-examples">e.g. {examples.join(' · ')}</span>}
    </label>
  )
}
