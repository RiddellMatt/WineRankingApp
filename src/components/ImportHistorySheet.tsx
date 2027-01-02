import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Wine } from '../types'
import { track } from '../lib/analytics'
import { formatScoreOutOf } from '../lib/scoreScale'
import { scrollEdgeOf } from '../lib/scrollEdge'
import {
  IMPORT_ERROR_MESSAGES,
  IMPORT_SOURCE_LABELS,
  isUnrated,
  parseWineTable,
  splitImportForPlan,
  topImportedWines,
  unknownTypesMessage,
  unreadableRatingsMessage,
  type ColumnChoice,
  type ColumnPick,
  type ImportPreview,
  type ImportSource,
  type RatingColumn,
} from '../lib/wineImport'
import { stillNew } from '../lib/heldImport'
import { readImportFile } from '../lib/importFile'
import { askConfirm, showToast } from '../lib/feedback'
import { nativePlatform } from '../lib/platform'
import { MAX_IMPORT_BYTES, SHARED_FILE_WORDS, sharedFileInImport, takeSharedFile, type SharedFile } from '../lib/sharedFile'
import { saySharedFileWaits, somethingOpen, unsaySharedFileWaits, useScreenClear, useSharedFile } from '../lib/useSharedFile'
import { lockAppScroll } from '../lib/lockAppScroll'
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

/**
 * The wines of "Go Pro" on this sheet: waiting for the purchase, on their way,
 * in the cellar, or not there yet although Pro is on. `already`: left out, because
 * the cellar had them. `kept`: the phone holds them.
 */
export type ImportArrival =
  | { state: 'asked' | 'sending' }
  | { state: 'added'; count: number; already: number; rated: number; unrated: number }
  | { state: 'waiting'; count: number; kept: boolean }

const TOO_BIG = 'That file is too big. Exports are usually well under 20 MB.'

interface Props {
  existing: readonly Wine[]
  /** `existing` has loaded, or given up. A shared file is read only then, so duplicates are counted. */
  cellarSettled: boolean
  pro: boolean
  /** Tasted wines a free account still has room for; null when there is no cap. */
  freeSlots: number | null
  /** Whether wines that don't fit yet can be kept until the account goes Pro. */
  canHoldBack: boolean
  /** The Pro sheet is open over this one. */
  covered: boolean
  arrival: ImportArrival | null
  /** `kept`: the phone holds the ones for later. `unrated`: how many of those that went in have no rating. */
  onImport: (now: Wine[], later: Wine[], preview: ImportPreview) => Promise<{ kept: boolean; unrated: number }>
  /** Holds the picked wines (null: they wait already), then opens the Pro sheet. `added`: the ids that weren't held yet. */
  onGoPro: (picked: { wines: Wine[]; source: ImportSource } | null) => { kept: boolean; added: string[] }
  /** Which of these wines without a rating wait for Pro with a score, and what goes in for each. 0: nothing is held. */
  waitingScores: (wines: Wine[]) => ReadonlyMap<string, Wine> | 0
  /** Another file is wanted: `added` are the ids this one's "Go Pro" held. */
  onDropPicked: (added: string[]) => void
  onRetry: () => void
  /** Shows the Cellar tab behind the sheet, which then closes. */
  onSeeCellar: () => void
  onClose: () => void
}

type Step = 'pick' | 'columns' | 'preview' | 'saving' | 'done'

const plural = (n: number, word = 'wine') => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

/**
 * Bring a tasting history in from Vivino, CellarTracker or a spreadsheet.
 * Free accounts keep their best-rated wines now; the rest wait for Pro.
 */
export function ImportHistorySheet({
  existing,
  cellarSettled,
  pro,
  freeSlots,
  canHoldBack,
  covered,
  arrival,
  onImport,
  onGoPro,
  waitingScores,
  onDropPicked,
  onRetry,
  onSeeCellar,
  onClose,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [error, setError] = useState<string | null>(null)
  const [picked, setPreview] = useState<ImportPreview | null>(null)
  // What was held for Pro can arrive while the preview is open: those wines aren't new any more (#877).
  const [cellarWhenRead, setCellarWhenRead] = useState<ReadonlySet<string>>(new Set())
  const preview = useMemo(() => {
    if (!picked || step !== 'preview') return picked
    const wines = stillNew(picked.wines, existing, cellarWhenRead)
    const unratedWines = stillNew(picked.unratedWines, existing, cellarWhenRead)
    const arrived = picked.wines.length + picked.unratedWines.length - wines.length - unratedWines.length
    return { ...picked, wines, unratedWines, unrated: picked.unrated - picked.unratedWines.length + unratedWines.length, duplicates: picked.duplicates + arrived }
  }, [picked, existing, step, cellarWhenRead])
  const [addUnrated, setAddUnrated] = useState(false)
  /** Nothing else is new, so there is nothing to choose: the wines without a rating are the import (#939). */
  const onlyUnrated = preview != null && preview.wines.length === 0 && preview.unratedWines.length > 0
  const withUnrated = onlyUnrated || addUnrated
  // What they wait with is part of what the preview says of these wines (#939).
  const waitingWines = (step === 'preview' || step === 'saving') && preview ? waitingScores(preview.unratedWines) || null : null
  const waiting = waitingWines?.size ?? 0
  /** What the import adds. */
  const adding = useMemo(
    () => (!preview ? [] : withUnrated ? [...preview.wines, ...preview.unratedWines] : preview.wines),
    [preview, withUnrated],
  )
  // An import that failed says nothing about wines that got in since.
  const listed = step === 'preview' && preview ? preview.wines.length + preview.unratedWines.length : undefined
  const listedBefore = useRef(listed)
  useEffect(() => {
    const before = listedBefore.current
    listedBefore.current = listed
    if (listed === 0 || (before !== undefined && listed !== undefined && listed < before)) setError(null)
  }, [listed])
  const [result, setResult] = useState<{ added: number; unrated: number; later: number; kept: boolean } | null>(null)
  /** The ids "Go Pro" held from this file, and whether the phone could keep them. */
  const heldIds = useRef<string[]>([])
  const [notKept, setNotKept] = useState(false)
  const [reading, setReading] = useState(false)
  // Kept while asking which column is which, so the file isn't read twice.
  const [table, setTable] = useState<string[][] | null>(null)
  const [choice, setChoice] = useState<ColumnChoice | null>(null)
  const [pickedName, setPickedName] = useState<number | null>(null)
  const [pickedRating, setPickedRating] = useState<RatingColumn | null>(null)
  const [pickedFirstRow, setPickedFirstRow] = useState<ColumnPick['firstRow']>(null)
  const asksFirstRow =
    pickedRating === 'none' ? choice?.firstRowUnclearWithout === true : pickedRating != null && choice?.firstRowUnclear[pickedRating] === true
  const columnsReady =
    pickedName != null && pickedRating != null && pickedName !== pickedRating && (!asksFirstRow || pickedFirstRow != null)

  // These screens scroll above their buttons: a fade says there is more to read.
  const bodyRef = useRef<HTMLDivElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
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

  // The rating column is what an error on that step is about: bring it, and the error under it, into view.
  const ratingRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (step !== 'columns' || !error || !body || !ratingRef.current) return
    body.scrollTop += ratingRef.current.getBoundingClientRect().top - body.getBoundingClientRect().top
  }, [step, error])

  // The lines above the switch change with it: at large text it would leave the screen. It is last, so stay at the end.
  const switched = useRef(false)
  useLayoutEffect(() => {
    if (switched.current && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    switched.current = false
  }, [addUnrated])

  function fail(reason: string, message: string) {
    setError(message)
    track({ name: 'history_import_failed', props: { reason } })
  }

  function applyTable(rows: string[][], columns?: ColumnPick) {
    const parsed = parseWineTable(rows, existing, { columns })
    setTable(rows)
    if (!parsed.ok) {
      if (parsed.error === 'pick_columns') {
        setChoice(parsed.choice)
        setPickedName(parsed.choice.name)
        setPickedRating(parsed.choice.rating)
        setPickedFirstRow(null)
        setStep('columns')
        track({ name: 'history_import_failed', props: { reason: 'pick_columns' } })
        return
      }
      if (parsed.error === 'unreadable_ratings') {
        fail('no_wines', unreadableRatingsMessage(parsed.example, columns != null))
        return
      }
      fail(parsed.error, IMPORT_ERROR_MESSAGES[parsed.error])
      return
    }
    setPreview(parsed.preview)
    setAddUnrated(false)
    setCellarWhenRead(new Set(existing.map((wine) => wine.id)))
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
    if (file.size > MAX_IMPORT_BYTES) {
      fail('too_big', TOO_BIG)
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
    if (!table || pickedName == null || pickedRating == null || !columnsReady) return
    setError(null)
    // They may have been held from the preview this step was opened from.
    dropHeld()
    applyTable(table, { name: pickedName, rating: pickedRating, firstRow: pickedFirstRow })
  }

  const split = preview ? splitImportForPlan(adding, pro ? null : freeSlots) : null

  async function confirm() {
    if (!preview || !split) return
    setPreview(preview)
    setStep('saving')
    setError(null)
    const later = canHoldBack ? split.later : []
    try {
      const { kept, unrated } = await onImport(split.now, later, preview)
      setNotKept(!kept)
      if (!kept && split.now.length === 0) {
        setStep('preview')
        return
      }
      setResult({ added: split.now.length, unrated, later: later.length, kept })
      setStep('done')
    } catch (e) {
      setError(`Could not import your wines: ${(e as Error).message}`)
      setStep('preview')
    }
  }

  function goPro() {
    // On the last step they wait already.
    const held = onGoPro(step === 'done' || !preview ? null : { wines: adding, source: preview.source })
    if (step === 'done') return
    heldIds.current.push(...held.added)
    setNotKept(!held.kept)
  }

  /** Lets go of what "Go Pro" held from this file, or only of these wines. */
  function dropHeld(wines?: readonly Wine[]) {
    const drop = wines ? new Set(wines.map((wine) => wine.id)) : null
    const dropped = heldIds.current.filter((id) => !drop || drop.has(id))
    if (dropped.length > 0) onDropPicked(dropped)
    heldIds.current = heldIds.current.filter((id) => !dropped.includes(id))
    setNotKept(false)
  }

  function chooseUnrated(add: boolean) {
    switched.current = true
    setAddUnrated(add)
    // "Go Pro" may have held them while the switch was on.
    if (!add && preview) dropHeld(preview.unratedWines)
  }

  /** From the preview: there is a ratings column after all. */
  function pickRatings() {
    if (!preview?.noRatings) return
    setChoice(preview.noRatings)
    setPickedName(preview.noRatings.name)
    setPickedRating('none')
    setError(null)
    setStep('columns')
  }

  function chooseAnother() {
    onDropPicked(heldIds.current)
    heldIds.current = []
    setNotKept(false)
    setChoice(null)
    setTable(null)
    setPreview(null)
    setError(null)
    setStep('pick')
  }

  useEffect(() => lockAppScroll(), [])

  /** Pro came while its wines waited here: the sheet shows how they are doing instead. */
  const arriving = pro ? arrival : null
  const busy = step === 'saving'
  const sheet = useSheetDismiss({ onClose, locked: busy })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true), busy: () => busy, covered: () => covered })
  const closeSheet = () => void sheet.close()

  // A file another app shared while this sheet is open, or the one it was opened for (#940).
  const shared = useSharedFile()
  const screen = useScreenClear(shared !== null)
  /** Taken by this sheet, and read once the cellar is there. Closing the sheet lets go of it. */
  const [fromShare, setFromShare] = useState<SharedFile | null>(null)
  const [asking, setAsking] = useState(false)
  const sharedStep = sharedFileInImport({
    step,
    between: reading || asking || sheet.closing !== false,
    arriving: arriving !== null,
    covered: covered || screen === 'covered',
  })
  const arrivingNow = useRef(false)
  arrivingNow.current = arriving !== null
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useLayoutEffect(() => {
    if (!shared) return
    // Something just opened over this: `screen` says so next.
    if (sharedStep !== 'say' && somethingOpen()) return
    if (sharedStep === 'say') saySharedFileWaits(shared)
    else if (sharedStep === 'load') {
      unsaySharedFileWaits()
      setError(null)
      setFromShare(takeSharedFile())
    } else if (sharedStep === 'ask' && 'problem' in shared) {
      // Nothing to choose between: what is open stays.
      takeSharedFile()
      showToast(shared.problem === 'too_big' ? TOO_BIG : SHARED_FILE_WORDS.unopened, 'error')
    } else if (sharedStep === 'ask') {
      unsaySharedFileWaits()
      setAsking(true)
      void askConfirm({
        title: 'Use the new file?',
        message: "The one you're looking at hasn't been imported.",
        confirmLabel: 'Use new file',
        cancelLabel: 'Keep this one',
      }).then((useNew) => {
        // The sheet went while this was asked: the app opens the file, unless they said no.
        if (!mounted.current) {
          if (!useNew) takeSharedFile()
          return
        }
        setAsking(false)
        // Pro came meanwhile, and its wines are going in.
        if (useNew && arrivingNow.current) return
        const next = takeSharedFile()
        if (!useNew || !next) return
        chooseAnother()
        setFromShare(next)
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, sharedStep, screen])
  useLayoutEffect(() => {
    if (!fromShare || !cellarSettled) return
    setFromShare(null)
    if ('file' in fromShare) void readFile(fromShare.file)
    else if (fromShare.problem === 'too_big') fail('too_big', TOO_BIG)
    else fail('unopened', SHARED_FILE_WORDS.unopened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromShare, cellarSettled])
  function seeCellar() {
    onSeeCellar()
    closeSheet()
  }
  const sourceLabel = preview ? IMPORT_SOURCE_LABELS[preview.source] : ''
  /** What the file doesn't say, and what of it isn't imported (#998). */
  const unsaved = preview && (
    <>
      <UnknownTypes preview={preview} adding={adding} waiting={waitingWines} />
      {preview.bottleCounts && <p className="import-skipped">Bottle counts aren't imported.</p>}
    </>
  )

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

        {arriving && <Arriving arrival={arriving} onRetry={onRetry} onSeeCellar={seeCellar} />}

        {!arriving && step === 'pick' && (
          <>
            <div className="rank-reveal-body" ref={bodyRef}>
              <h2 id="import-title" className="rank-reveal-title">
                Import your wines
              </h2>
              <p className="rank-reveal-lead">
                Use your own spreadsheet, or your export from Vivino or CellarTracker.
              </p>
              {/* Titles the importer knows; scripts/wine-import.test.ts imports a file with exactly these. */}
              <dl className="import-fields">
                <dt>Each wine needs</dt>
                <dd>Wine name</dd>
                <dt>Also read, if you have them</dt>
                <dd>Rating (out of 5, 10 or 100), Producer, Vintage, Type, Grape, Region, Country, Date tasted, Place, Notes, Price</dd>
              </dl>
              <p className="import-fields-note">
                In your own spreadsheet, use these as column titles. You can add wines without a rating too.
                Scores out of 20 work when written like 18/20.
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
                  {/* Android can't share to Decanti yet (#940). */}
                  {nativePlatform() === 'ios' && (
                    <>
                      <li>From Mail, Gmail or a drive app, you can also share the file and choose Decanti.</li>
                      <li>
                        To pick from Google Drive or OneDrive: tap Choose file, then Browse, the ⋯ button, then Edit, and
                        switch them on.
                      </li>
                    </>
                  )}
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
                  disabled={reading || fromShare !== null}
                  onClick={() => inputRef.current?.click()}
                >
                  {reading || fromShare ? 'Reading…' : 'Choose file'}
                </button>
              </div>
              <button type="button" className="link-btn rank-reveal-done" onClick={closeSheet}>
                Cancel
              </button>
            </div>
          </>
        )}

        {!arriving && step === 'columns' && choice && (
          <>
            <div className="rank-reveal-body" ref={bodyRef}>
              <h2 id="import-title" className="rank-reveal-title">
                Which columns are which?
              </h2>
              <p className="rank-reveal-lead">
                {columnsLead(choice)}
              </p>
              {/* First, so it shows at any text size: Continue waits for it. */}
              {asksFirstRow && (
                <label className="import-column">
                  <span className="import-column-label">First row</span>
                  <select
                    value={pickedFirstRow ?? ''}
                    onChange={(e) => {
                      setPickedFirstRow((e.target.value || null) as ColumnPick['firstRow'])
                      setError(null)
                    }}
                  >
                    <option value="">Wine or titles?</option>
                    <option value="wine">A wine</option>
                    <option value="titles">Column titles</option>
                  </select>
                  <span className="import-column-examples">
                    {[pickedName, pickedRating].map((index) => typeof index === 'number' && choice.examples[index]?.[0]).filter(Boolean).join(' · ')}
                  </span>
                </label>
              )}
              <ColumnSelect
                label="Wine"
                choice={choice}
                value={pickedName}
                onChange={(index) => {
                  if (index === 'none') return
                  setPickedName(index)
                  setError(null)
                }}
              />
              <div ref={ratingRef}>
                <ColumnSelect
                  label="Your rating"
                  orNone
                  choice={choice}
                  value={pickedRating}
                  onChange={(index) => {
                    setPickedRating(index)
                    setError(null)
                  }}
                />
                {error && (
                  <p className="import-error" role="alert">
                    {error}
                  </p>
                )}
              </div>
            </div>
            <div className={`rank-reveal-footer${moreBelow ? ' has-more-above' : ''}`}>
              {pickedName != null && pickedName === pickedRating && (
                <p className="import-error" role="alert">
                  Pick two different columns.
                </p>
              )}
              <div className="rank-reveal-actions">
                <button
                  type="button"
                  className="btn primary upload-local-single"
                  disabled={!columnsReady}
                  onClick={confirmColumns}
                >
                  Continue
                </button>
              </div>
              <button
                type="button"
                className="link-btn rank-reveal-done"
                onClick={chooseAnother}
              >
                Choose a different file
              </button>
            </div>
          </>
        )}

        {!arriving && (step === 'preview' || step === 'saving') && preview && split && (
          <>
            <div className="rank-reveal-body" ref={bodyRef}>
              <h2 id="import-title" className="rank-reveal-title">
                {adding.length > 0
                  ? `${plural(adding.length)} from ${sourceLabel}`
                  : `Nothing new in ${sourceLabel}`}
              </h2>
              {/* Above the wines: at large text only the first lines show without scrolling. */}
              {split.later.length > 0 && (
                <p className="rank-reveal-lead">
                  {split.now.length > 0
                    ? `Your free cellar has room for ${split.now.length} more, so we'll add ${addedNow(split.now)}.`
                    : 'Your free cellar is full.'}{' '}
                  {notKept
                    ? "This phone has no room to keep the rest for later. Go Pro now to import them all, or choose this file again once you're Pro."
                    : canHoldBack
                    ? split.now.length === 0
                      ? `${split.later.length === 1 ? 'It waits' : `All ${split.later.length.toLocaleString()} wait`} on this device for Pro.`
                      : split.later.length === 1
                      ? 'The other one stays on this device and goes in as soon as you go Pro.'
                      : `The other ${split.later.length.toLocaleString()} stay on this device and go in as soon as you go Pro.`
                    : `Go Pro to import all ${adding.length.toLocaleString()}.`}
                </p>
              )}
              {onlyUnrated && (
                <p className="rank-reveal-lead">{unratedLead(preview.unratedWines.length, waiting)}</p>
              )}
              {onlyUnrated && preview.noRatings && (
                <p className="rank-reveal-lead">
                  {noRatingsLine(preview.noRatings)}{' '}
                  <button type="button" className="link-btn import-pick-ratings" disabled={busy} onClick={pickRatings}>
                    Pick the column
                  </button>
                </p>
              )}
              {preview.scale != null && !onlyUnrated && <p className="import-skipped">Ratings read as out of {preview.scale}.</p>}
              <ImportSkipped preview={preview} withUnrated={withUnrated} />
              <UnreadPrices preview={preview} adding={adding} />
              {preview.wines.length > 0 && (
                <ul className="import-top" aria-label="Your top rated">
                  {topImportedWines(preview.wines).map((wine) => (
                    <li key={wine.id}>
                      <span className="import-top-name">{wineLabel(wine)}</span>
                      <span className="import-top-score">{formatScoreOutOf(wine.ratingEnjoyment)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {/* With no scores to show, above the names: at large text the lines would be cut off below them. */}
              {onlyUnrated && unsaved}
              {/* No scores to show: the names, so a badly read one is seen before importing. */}
              {onlyUnrated && (
                <ul className="import-top" aria-label="First wines in the file">
                  {preview.unratedWines.slice(0, 3).map((wine) => (
                    <li key={wine.id}>
                      <span className="import-top-name">{wineLabel(wine)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {/* Under the wines: above them, the best-rated one and its score would leave a small screen at large text (#955). */}
              {!onlyUnrated && unsaved}
              {/* Last: how the ratings were read shows first at any text size (#955). */}
              {preview.wines.length > 0 && preview.unratedWines.length > 0 && (
                <label className="push-settings-row import-unrated">
                  <input
                    type="checkbox"
                    role="switch"
                    className="settings-switch"
                    aria-labelledby="import-unrated-label"
                    aria-describedby="import-unrated-detail"
                    checked={addUnrated}
                    disabled={busy}
                    onChange={(e) => chooseUnrated(e.target.checked)}
                  />
                  <span>
                    <span id="import-unrated-label">Also add {plural(preview.unratedWines.length)} without a rating</span>
                    <span id="import-unrated-detail" className="push-settings-detail">
                      {unratedDetail(preview.unratedWines.length, waiting)}
                    </span>
                  </span>
                </label>
              )}
            </div>
            <div className={`rank-reveal-footer${moreBelow ? ' has-more-above' : ''}`}>
              {error && (
                <p className="import-error" role="alert">
                  {error}
                </p>
              )}
              <div className="rank-reveal-actions">
                {split.later.length > 0 ? (
                  <>
                    <button type="button" className="btn primary" disabled={busy} onClick={goPro}>
                      Go Pro, import all
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={busy || (split.now.length === 0 && (!canHoldBack || notKept))}
                      onClick={() => void confirm()}
                    >
                      {busy ? 'Importing…' : split.now.length > 0 ? `Import ${split.now.length}` : 'Keep for later'}
                    </button>
                  </>
                ) : adding.length > 0 ? (
                  <button
                    type="button"
                    className="btn primary upload-local-single"
                    disabled={busy}
                    onClick={() => void confirm()}
                  >
                    {busy ? 'Importing…' : `Import ${plural(adding.length)}`}
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                className="link-btn rank-reveal-done"
                disabled={busy}
                onClick={chooseAnother}
              >
                Choose a different file
              </button>
            </div>
          </>
        )}

        {!arriving && step === 'done' && result && (
          <>
            <h2 id="import-title" className="rank-reveal-title">
              {result.added > 0 ? `Added ${plural(result.added)}` : 'Saved for later'}
            </h2>
            <p className="rank-reveal-lead">
              {result.added > 0 && result.unrated === 0 ? 'They are ranked in your cellar now. ' : ''}
              {result.unrated > 0 ? `${notRatedYet(result.unrated)} ` : ''}
              {result.later > 0
                ? result.kept
                  ? `${plural(result.later)} will go in when you go Pro.`
                  : `This phone has no room to keep the other ${plural(result.later)}. Go Pro now to add them, or choose the file again once you're Pro.`
                : result.unrated > 0
                ? ''
                : 'Taste details are filled in from each grape. You can fine-tune any of them.'}
            </p>
            <div className="rank-reveal-actions">
              {result.later > 0 && (
                <button type="button" className="btn primary" onClick={goPro}>
                  Go Pro
                </button>
              )}
              <button
                type="button"
                className={`btn ${result.later > 0 ? 'ghost' : 'primary upload-local-single'}`}
                onClick={seeCellar}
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

/** After "Go Pro": the wines go in by themselves, and this says how far they are. */
function Arriving({ arrival, onRetry, onSeeCellar }: { arrival: ImportArrival; onRetry: () => void; onSeeCellar: () => void }) {
  const lost = arrival.state === 'waiting' && !arrival.kept
  let title = 'Importing…'
  let text = 'Pro is on. Your wines are going into your cellar.'
  if (arrival.state === 'added' && arrival.count === 0 && arrival.rated > 0) {
    title = arrival.rated === 1 ? 'Score added' : 'Scores added'
    text = arrival.rated === 1 ? 'Your score is on a wine that was already in your cellar.' : `Your scores are on ${plural(arrival.rated)} that were already in your cellar.`
    if (arrival.already > 0) text += ` ${thereAlready(arrival.already)}`
    if (arrival.unrated > 0) text += ` ${notRatedYet(arrival.unrated)}`
  } else if (arrival.state === 'added' && arrival.count === 0) {
    title = 'Already in your cellar'
    text = `${arrival.already === 1 ? 'That wine was' : `All ${plural(arrival.already)} were`} there before, so nothing was added.`
  } else if (arrival.state === 'added') {
    title = `Added ${plural(arrival.count)}`
    const scored =
      arrival.rated === 0 ? '' : `Your ${arrival.rated === 1 ? 'score was' : 'scores were'} added to ${plural(arrival.rated)} that ${arrival.rated === 1 ? 'was' : 'were'} already there. `
    const left = arrival.already > 0 ? `${thereAlready(arrival.already)} ` : ''
    text = `They are in your cellar now. ${scored}${left}Taste details are filled in from each grape. You can fine-tune any of them.`
    if (arrival.unrated > 0) text += ` ${notRatedYet(arrival.unrated)}`
  } else if (arrival.state === 'waiting') {
    title = "Your wines aren't in yet"
    text = lost
      ? `Pro is on, but ${plural(arrival.count)} couldn't reach your account, and this phone has no room to keep them. Try again before you close Decanti.`
      : `Pro is on, but ${plural(arrival.count)} couldn't reach your account. They're kept on this phone and go in by themselves. You don't need to choose the file again.`
  }
  return (
    <>
      <div role="status">
        <h2 id="import-title" className="rank-reveal-title">
          {title}
        </h2>
        <p className="rank-reveal-lead">{text}</p>
      </div>
      <div className="rank-reveal-actions">
        {lost && (
          <button type="button" className="btn primary" onClick={onRetry}>
            Try again
          </button>
        )}
        <button
          type="button"
          className={`btn ${lost ? 'ghost' : 'primary upload-local-single'}`}
          onClick={onSeeCellar}
        >
          See my cellar
        </button>
      </div>
    </>
  )
}

function wineLabel(wine: Wine): string {
  return [wine.winery, wine.name, wine.vintage].filter(Boolean).join(' ')
}

function thereAlready(count: number): string {
  return `${plural(count)} ${count === 1 ? 'was' : 'were'} there already.`
}

/** With nothing else new in the file: what its wines go in as. `waiting` of them have a score waiting for Pro. */
function unratedLead(count: number, waiting: number): string {
  if (waiting === 0) {
    return count === 1
      ? "This one doesn't have your rating. It'll go in as a wine you've had, not rated yet."
      : "None of these have your rating. They'll go in as wines you've had, not rated yet."
  }
  const scores = waiting === 1 ? 'your score, which goes in with it' : 'your scores, which go in with them'
  if (waiting === count) return `${count === 1 ? 'This one is' : `These ${count.toLocaleString()} are`} waiting for Pro with ${scores}.`
  const rest = count - waiting
  return `${waiting.toLocaleString()} of these ${waiting === 1 ? 'is' : 'are'} waiting for Pro with ${scores}. ${
    rest === 1
      ? "The other one doesn't have your rating, and goes in as a wine you've had, not rated yet."
      : `The other ${rest.toLocaleString()} don't have your rating, and go in as wines you've had, not rated yet.`
  }`
}

/** Why there are no ratings, naming any column of numbers that wasn't used as them (#939). */
function noRatingsLine({ emptyColumn, unused = [] }: ColumnChoice): string {
  const empty = emptyColumn ? `The “${emptyColumn}” column has no ratings.` : ''
  if (unused.length === 0) return empty || "We didn't find a ratings column."
  const names = unused.map((name) => `“${name}”`)
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`
  return `${empty ? `${empty} ` : ''}We didn't use ${listed} as your rating.`
}

/** Under the switch. */
function unratedDetail(count: number, waiting: number): string {
  if (waiting === 0) return count === 1 ? "It goes in as a wine you've had, not rated yet." : "They go in as wines you've had, not rated yet."
  const scores = waiting === 1 ? 'your score' : 'your scores'
  if (waiting === count) return `${count === 1 ? 'It is' : 'They are'} waiting for Pro with ${scores}, which ${count === 1 ? 'goes' : 'go'} in too.`
  const rest = count - waiting
  return `${waiting.toLocaleString()} ${waiting === 1 ? 'is' : 'are'} waiting for Pro with ${scores}. ${
    rest === 1 ? "The other goes in as a wine you've had" : "The rest go in as wines you've had"
  }, not rated yet.`
}

function notRatedYet(count: number): string {
  return `${plural(count)} ${count === 1 ? "isn't rated yet. Open it" : "aren't rated yet. Open one"} and tap Rate it.`
}

/** "your 5 best-rated now", or what is true when wines without a rating are among them. */
function addedNow(now: readonly Wine[]): string {
  const unrated = now.filter(isUnrated).length
  if (unrated === 0) return `your ${now.length} best-rated now`
  return unrated === now.length ? `${now.length} now` : `${now.length} now, your best-rated first`
}

function ImportSkipped({ preview, withUnrated }: { preview: ImportPreview; withUnrated: boolean }) {
  const parts: string[] = []
  if (preview.duplicates > 0) parts.push(`${plural(preview.duplicates)} already in your cellar`)
  // More than one import takes (`MAX_IMPORT_WINES`) stay out with the others in.
  const unrated = preview.unrated - (withUnrated ? preview.unratedWines.length : 0)
  if (unrated > 0) parts.push(`${plural(unrated)} without your rating`)
  const notes = preview.notesRemoved + (withUnrated ? preview.unratedNotesRemoved : 0)
  if (notes > 0) {
    parts.push(`${notes === 1 ? 'a note' : `${notes} notes`} with words we don't allow`)
  }
  // Last, so the example it ends with isn't read as part of the list.
  if (preview.unreadable > 0) {
    parts.push(`${plural(preview.unreadable)} with a rating we couldn't read, such as “${preview.unreadableExample}”`)
  }
  if (parts.length === 0) return null
  return <p className="import-skipped">Left out: {parts.join(', ')}.</p>
}

function UnreadPrices({ preview, adding }: { preview: ImportPreview; adding: readonly Wine[] }) {
  // Counted from the wines still listed: some may have reached the cellar since.
  const unread = new Set(preview.unreadPrices)
  const count = adding.filter((wine) => unread.has(wine.id)).length
  if (count === 0) return null
  return (
    <p className="import-skipped">
      {count === 1 ? "1 price we couldn't read is blank." : `${count.toLocaleString()} prices we couldn't read are blank.`}
    </p>
  )
}

function UnknownTypes({ preview, adding, waiting }: { preview: ImportPreview; adding: readonly Wine[]; waiting: ReadonlyMap<string, Wine> | null }) {
  const unknown = new Set(preview.unknownTypes)
  // One that waits for Pro with a score goes in as it waits, which may be with a type.
  const red = adding.filter((wine) => unknown.has(wine.id) && (waiting?.get(wine.id)?.type ?? 'Red') === 'Red')
  const message = unknownTypesMessage(red.map(wineLabel))
  return message && <p className="import-skipped">{message}</p>
}

/** Says which columns are only our guess, at the top, where it shows before Continue at any text size. */
function columnsLead({ nameGuessed, ratingGuessed, rating }: ColumnChoice): string {
  if (rating === 'none') {
    return `We didn't find a ratings column. If your ratings are in this file, pick their column.${nameGuessed ? " The wine column is our guess. Check that it's right." : ''}`
  }
  if (nameGuessed && ratingGuessed) {
    return "We couldn't tell from the column titles, so both columns are our guess. Check that they're right."
  }
  if (nameGuessed || ratingGuessed) {
    return `We couldn't tell from the column titles, so the ${ratingGuessed ? 'rating' : 'wine'} column is our guess. Check that it's right.`
  }
  return "We couldn't tell from the column titles. Pick the one with the wine and the one with your rating."
}

function ColumnSelect({
  label,
  orNone = false,
  choice,
  value,
  onChange,
}: {
  label: string
  /** The file may not have this column. */
  orNone?: boolean
  choice: ColumnChoice
  value: RatingColumn | null
  onChange: (index: RatingColumn | null) => void
}) {
  const examples = typeof value === 'number' ? choice.examples[value] ?? [] : []
  return (
    <label className="import-column">
      <span className="import-column-label">{label}</span>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'none' ? 'none' : Number(e.target.value))}
      >
        <option value="">Choose a column</option>
        {orNone && <option value="none">They aren't in this file</option>}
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
