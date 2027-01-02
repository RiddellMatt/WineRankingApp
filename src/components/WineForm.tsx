import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { track } from '../lib/analytics'
import {
  aiLabelToScanResult,
  LabelScanError,
  labelScanSummary,
  scanLabelWithAi,
  type LabelScanField,
} from '../lib/labelScanApi'
import { showError, showToast } from '../lib/feedback'
import {
  freeScansAfterBasicFallback,
  failureOnPlan,
  isLabelNetworkError,
  labelAppFailure,
  labelNetworkFailure,
  labelNoneLeftFailure,
  labelRequestFailure,
  requestUsedNoScan,
  basicReadFailure,
  type ScanFailure,
} from '../lib/scanFailure'
import { aiScanConsent, useAiScanConsent } from '../lib/aiScanConsent'
import { AI_SCAN_CONSENT_COPY } from '../lib/aiScanConsentCopy'
import { chooseAiScan } from '../lib/aiScanConsentSync'
import { AiScanConsentSheet, AiScanOffLine, type AiScanAnswer } from './AiScanConsentSheet'
import { ScanFailedCard } from './ScanFailedCard'
import { freeScansLeft, setFreeScansLeft, useFreeScansLeft } from '../lib/freeScans'
import { giveBackScan, recountScans, scanReturnsWaiting, settleScanReturns, useScanReturnPending } from '../lib/scanReturns'
import {
  baselineFromAiLabel,
  reportLabelScanCorrection,
  type LabelScanBaseline,
} from '../lib/scanCorrectionLog'
import { CONTENT_REJECTED_MESSAGE, containsBlockedPhrase } from '../lib/contentFilter'
import { applyCompositeRating, compositeScore } from '../lib/ranking'
import { suggestRegions } from '../lib/regionSuggestions'
import { journeyFormHints } from '../lib/journeys'
import type { ScanResult } from '../scanner'
import { hasTaste, lookupTaste } from '../tasteData'
import { WINE_TYPES, type RankingPreference, type TasteProfile, type Wine, type WineDraft, type WineFormPart, type WineType } from '../types'
import { catalogTags, tastingTagLabel } from '../lib/tastingTags'
import { triedWines } from '../lib/wishlist'
import {
  dismissKeyboard,
  focusNextTextField,
  isTextField,
  releaseKeyboardFrameSoon,
  shouldDismissKeyboardOnScroll,
} from '../lib/keyboardInset'
import { labelTypeAndGrape } from '../lib/labelScanType'
import { varietalFitsType } from '../lib/wineVarietals'
import { guessWineType } from '../lib/wineTypeGuess'
import { IconCamera, IconChevron, IconPen } from './icons/UiIcons'
import { wineTypePillClass } from '../lib/wineTypePill'
import { predictScore } from '../lib/predictScore'
import { PredictedScore } from './PredictedScore'
import type { TastePrior } from '../lib/tasteQuiz'
import { findFriendRatings, type FriendWine } from '../lib/friendRatings'
import { FriendRatingsLine } from './FriendRatingsLine'
import { ScoreReadout, ScoreSlider } from './ScoreSlider'
import { formatScoreOutOf } from '../lib/scoreScale'
import { TasteInput } from './TasteProfile'
import { TastingTagsInput } from './TastingTagsInput'
import { TriedOnField } from './TriedOnField'
import { DuplicateWineDialog } from './DuplicateWineDialog'
import { findCellarDuplicate, normalizePours, type Pour } from '../lib/winePours'
import { resolveWinePrices } from '../lib/winePrice'
import { formatTriedOn, isoDateFromLocal, normalizeTriedOn } from '../lib/wineMoments'
import {
  enjoymentAfterNightPick,
  openingTriedOn,
  companionDayLabel,
  sameNightCompanions,
  sameNightNote,
  sameWeekCompanions,
  type NightPick,
} from '../lib/sameNight'
import { mergeComparedWithIds } from '../lib/wineComparisons'
import { SameNightCompare } from './SameNightCompare'
import { WinePhotoField } from './WinePhotoField'
import { VarietalSelect } from './VarietalSelect'
import { RegionPicker } from './RegionPicker'
import { PlacePicker } from './PlacePicker'
import { ScanPourOverlay } from './ScanPourOverlay'
import { WithFriendsPicker } from './WithFriendsPicker'
import { fetchFriendships, friendDisplayLabel, type FriendProfile } from '../lib/friendsDb'
import { normalizeWithFriendIds } from '../lib/wineWithFriends'
import { CloseButton } from './CloseButton'
import { FormRow } from './FormRow'
import { fieldProblem } from '../lib/fieldProblem'
import type { OneUsePhoto } from '../lib/oneUsePhoto'
import { showInScrollBox, showWhileOpening } from '../lib/showInScrollBox'
import { askDiscard, DISCARD_CHANGES, ENTERED_NOT_SAVED, useTabTap } from '../lib/tabTap'
import { hasUnsavedWine, type WineFormInput } from '../lib/unsavedWine'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import { MilestoneGlyph } from './icons/MilestoneGlyph'

/** Said under the type choices, not above the button, where it would cover them at large text. */
const PICK_A_TYPE = 'Pick a type.'
/** For someone who doesn't know the wine: where the answer is. The scan can be of a menu or a shelf. */
const TYPE_HELP = 'Check the menu or label, or ask the staff.'

/** What a label says besides the name and type, in the order it is shown. */
const LABEL_FIELDS = ['winery', 'vintage', 'varietal', 'region'] as const
type LabelField = (typeof LABEL_FIELDS)[number]

/** How long a save may take before the form says it is saving. */
const SHOW_SAVING_MS = 250

interface Props {
  /** A draft from a menu can come without a type: the form then asks for one. */
  initial: WineDraft | null
  formMode?: 'tried' | 'wishlist'
  cellarWines?: Wine[]
  completedJourneys?: Set<string>
  /** `labelScanned` is true when a label scan filled in this form. */
  /** Resolves to why the wine wasn't saved, when the form should stay and say so. */
  onSave: (wine: Wine, meta: { labelScanned: boolean }) => void | Promise<string | void>
  onClose: () => void
  rankingPreference: RankingPreference
  pro?: boolean
  signedIn?: boolean
  cloudConfigured?: boolean
  onUpgrade?: (source: 'label_scan' | 'tasting_tags' | 'predicted_score') => void
  /** Open the label scan file picker once when adding a new wine. */
  autoOpenScan?: boolean
  /** The photo of a label, taken before this form opened: a new wine reads it at once, and it can't be read again. */
  scanPhoto?: OneUsePhoto | null
  /** Open at the note, ready to type, or at the photos. */
  openAt?: WineFormPart
  userId?: string
  /** The account can't be reached now (#452). */
  cantConnect?: boolean
  tastePrior?: TastePrior | null
  /** Rated bottles from friends' cellars, for "your friends rated this". */
  friendWines?: readonly FriendWine[]
  /** Close this form and show the cellar card for a wine already saved. */
  onViewExisting?: (wine: Wine) => void
  /** initial is a prefill for a new bottle, not an edit of that id. */
  createNew?: boolean
  /** A menu scan filled in this prefill: losing it takes another scan, so it asks before closing. */
  fromScan?: boolean
}

/** The phone's view of the connection, read when a label scan starts or fails. */
function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

export function WineForm({
  initial,
  formMode = 'tried',
  cellarWines = [],
  completedJourneys = new Set(),
  onSave,
  onClose,
  rankingPreference,
  pro = false,
  signedIn = false,
  cloudConfigured = false,
  onUpgrade,
  autoOpenScan = false,
  scanPhoto = null,
  openAt,
  userId,
  cantConnect = false,
  tastePrior = null,
  friendWines = [],
  onViewExisting,
  createNew = false,
  fromScan = false,
}: Props) {
  const wishlistForm = formMode === 'wishlist'
  const editingExisting = Boolean(initial) && !createNew
  const promoteFromWishlist = initial?.status === 'wishlist' && !wishlistForm
  const [name, setName] = useState(initial?.name ?? '')
  const [winery, setWinery] = useState(initial?.winery ?? '')
  const [vintage, setVintage] = useState(initial?.vintage?.toString() ?? '')
  // A new wine starts with no type. It is guessed from the name, grape and
  // region as the person types, and they can tap another one.
  const [type, setType] = useState<WineType | null>(initial?.type ?? null)
  // A prefilled wine without a type had nothing to guess from, so it isn't guessed again here (#537).
  const [typeTouched, setTypeTouched] = useState(Boolean(initial))
  /** The type the person tapped: a scan never changes it, even one that was already reading (#745). */
  const tappedTypeRef = useRef<WineType | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(editingExisting)
  const [detailsOpened, setDetailsOpened] = useState(detailsOpen)
  if (detailsOpen && !detailsOpened) setDetailsOpened(true)
  const [varietal, setVarietal] = useState(initial?.varietal ?? '')
  const [region, setRegion] = useState(initial?.region ?? '')
  const initialPrices = resolveWinePrices(initial ?? {})
  const [glassPrice, setGlassPrice] = useState(
    initialPrices.glassPrice != null ? String(initialPrices.glassPrice) : '',
  )
  const [bottlePrice, setBottlePrice] = useState(
    initialPrices.bottlePrice != null ? String(initialPrices.bottlePrice) : '',
  )
  const [purchasedAt, setPurchasedAt] = useState(initial?.purchasedAt ?? '')
  const [triedOn, setTriedOn] = useState<string | null>(() =>
    openingTriedOn({
      stored: initial?.triedOn,
      wishlist: wishlistForm,
      editingExistingTried: !createNew && initial?.status === 'tried',
      today: isoDateFromLocal(new Date()),
    }),
  )
  const [pours, setPours] = useState<Pour[]>(() => normalizePours(initial?.pours))
  const [duplicate, setDuplicate] = useState<Wine | null>(null)
  const allowDuplicateRef = useRef(false)
  const pendingWineRef = useRef<Wine | null>(null)
  const [photos, setPhotos] = useState<string[]>(initial?.photos ?? [])
  const [ratingEnjoyment, setRatingEnjoyment] = useState(
    initial?.ratingEnjoyment ?? initial?.rating ?? 0,
  )
  const [nightPicks, setNightPicks] = useState<Record<string, NightPick>>({})
  const [nightNote, setNightNote] = useState<string | null>(null)
  const [ratingValue, setRatingValue] = useState(initial?.ratingValue ?? 0)
  const [taste, setTaste] = useState<TasteProfile>(initial?.taste ?? {})
  // Wines whose taste was customized keep it; otherwise the reference
  // profile tracks the varietal/type as the user types.
  const [tasteTouched, setTasteTouched] = useState(
    hasTaste(initial?.taste) && initial?.tasteSource !== 'typical',
  )
  const [tasteBasedOn, setTasteBasedOn] = useState('')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [tastingTags, setTastingTags] = useState<string[]>(initial?.tastingTags ?? [])
  const [withFriendIds, setWithFriendIds] = useState<string[]>(
    normalizeWithFriendIds(initial?.withFriendIds),
  )
  const [acceptedFriends, setAcceptedFriends] = useState<FriendProfile[]>([])
  const [error, setError] = useState('')
  /** What the last save was refused for, until something is changed. */
  const [wrong, setWrong] = useState<{ field: HTMLInputElement } | null>(null)
  const [scanState, setScanState] = useState<'idle' | 'scanning' | 'done' | 'failed'>('idle')
  const [scanMode, setScanMode] = useState<'ai' | 'basic'>('basic')
  const [scanPct, setScanPct] = useState(0)
  const [scanSummary, setScanSummary] = useState('')
  /** The photo to send again when a scan failed for a reason a retry could fix. */
  const [scanRetryFile, setScanRetryFile] = useState<File | null>(null)
  /** An AI scan that failed: the card's words and offers. */
  const [scanFailure, setScanFailure] = useState<ScanFailure | null>(null)
  /** The last scan was a basic one the person chose after a network failure. */
  const [scanFallback, setScanFallback] = useState(false)
  // Fields an AI scan filled in but could not read clearly. Editing one clears it.
  const [unsureFields, setUnsureFields] = useState<LabelScanField[]>([])
  const isUnsure = (field: LabelScanField) => unsureFields.includes(field)
  const clearUnsure = (field: LabelScanField) =>
    setUnsureFields((current) => (current.includes(field) ? current.filter((f) => f !== field) : current))
  /** What the last scan asked to have checked. These stay on screen while they are corrected, until accepted. */
  const [checkFields, setCheckFields] = useState<LabelScanField[]>([])
  /** A scan filled this in: the wine is shown as it read it, not as fields. */
  const [wineRead, setWineRead] = useState(false)
  /** The last scan had something to check: its line follows what is still marked. */
  const [checkAsked, setCheckAsked] = useState(false)
  /** "Fix details": the same wine as fields. */
  const [fixing, setFixing] = useState(false)
  /** The scanned picture, to compare with. It is only shown here: it isn't kept with the wine. */
  const [labelPhoto, setLabelPhoto] = useState<string | null>(null)
  const labelPhotoRef = useRef<string | null>(null)
  const scannedFileRef = useRef<File | null>(null)
  const [typesOpen, setTypesOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(Boolean(initial?.notes) || openAt === 'note')
  const [photosOpen, setPhotosOpen] = useState(Boolean(initial?.photos?.length) || openAt === 'photos')
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const openAtRef = useRef<HTMLDivElement>(null)
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null)
  const scanInputRef = useRef<HTMLInputElement>(null)
  const failedCardRef = useRef<HTMLDivElement>(null)
  const formBodyRef = useRef<HTMLDivElement>(null)
  const typeFieldRef = useRef<HTMLDivElement>(null)
  const upFieldsRef = useRef<HTMLDivElement>(null)
  /** A menu or shelf wine nobody could read the type of: this form is here to ask for it. */
  const askType = Boolean(initial && !initial.type)
  /** Read from the saved wine, so moving the slider doesn't change it. */
  const awaitsRating = editingExisting && !wishlistForm && initial?.status !== 'wishlist' && !((initial?.ratingEnjoyment ?? initial?.rating ?? 0) > 0)
  /** Scored before this form opened, so a comparison is offered, not asked. */
  const [openedScored] = useState(ratingEnjoyment > 0)
  const ratingRef = useRef<HTMLDivElement>(null)
  /** A scan filled the form and its score is below what shows: a button by the save says so, until there is one. */
  const [scoreBelow, setScoreBelow] = useState(false)
  const scanAbortRef = useRef<AbortController | null>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const aiScanBaselineRef = useRef<LabelScanBaseline | null>(null)
  /** Null until it is known: no number is shown, and the server decides a scan. */
  const freeScans = useFreeScansLeft(userId)
  const returnPending = useScanReturnPending(userId)
  // Free accounts use their shared free AI scans; then the on-device reader takes over.
  const aiAvailable = signedIn && cloudConfigured && (pro || freeScans !== 0)
  // They could use AI scans but turned them down: no photo leaves the phone (#616).
  const aiOff = useAiScanConsent(userId) === 'off' && aiAvailable
  /** The consent sheet is open: for this photo, or for none when it came from "Turn on". */
  const [asking, setAsking] = useState<{ userId?: string; file?: File } | null>(null)
  const triedCellar = useMemo(() => triedWines(cellarWines), [cellarWines])

  useEffect(() => {
    if (scanState !== 'done' && scanState !== 'failed') return
    dismissKeyboard()
    formBodyRef.current?.scrollTo({ top: 0 })
    // At large text a failed scan's buttons can start under the pinned button (#957).
    if (formBodyRef.current && failedCardRef.current) showInScrollBox(formBodyRef.current, failedCardRef.current, 'auto')
    // The photo picker hands focus back after it closes. Blur again so the
    // keyboard stays down until the person taps a field.
    const timers = [80, 320, 700].map((ms) => window.setTimeout(dismissKeyboard, ms))
    // At large text the wine fills the form, and nothing else says there is a score to give (#1016).
    const look = () => {
      const [body, number] = [formBodyRef.current, ratingRef.current?.querySelector('.score-slider-head')]
      if (!body || !number || body.scrollTop > 0) return
      setScoreBelow(scanState === 'done' && number.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom)
    }
    look()
    timers.push(window.setTimeout(look, 350))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [scanState])

  function finishClose() {
    dismissKeyboard()
    releaseKeyboardFrameSoon()
    onClose()
  }

  /** Fields holding something the form can't see yet: a place or region not chosen, a tag not added, a photo still being added. */
  const draftsRef = useRef(new Set<string>())
  const noteDraft = (field: string) => (typed: boolean) => {
    if (typed) draftsRef.current.add(field)
    else draftsRef.current.delete(field)
  }

  const input: WineFormInput = {
    // A guess follows the name, grape and region by itself.
    name, winery, vintage, type: typeTouched ? type : null, varietal, region, glassPrice, bottlePrice, purchasedAt, notes, tastingTags, ratingEnjoyment, ratingValue,
    triedOn, pours, photos, withFriendIds,
    taste: tasteTouched ? taste : null,
    comparedWithIds: Object.keys(nightPicks),
  }
  const [opened] = useState(input)
  /** The wine as a label scan filled it in, when nothing was entered before. */
  const asReadRef = useRef<WineFormInput | null>(null)
  const readRef = useRef(false)
  useLayoutEffect(() => {
    if (!readRef.current) return
    readRef.current = false
    asReadRef.current = input
  })
  const hasEntered = () => draftsRef.current.size > 0 || hasUnsavedWine(asReadRef.current ?? opened, input)
  // As it is now: a scan answers long after the render that started it.
  const hasEnteredRef = useRef(hasEntered)
  hasEnteredRef.current = hasEntered
  // Something closing would throw away: any change, or a scanned wine not saved yet.
  const hasUnsavedInput = () => fromScan || asReadRef.current !== null || hasEntered()
  const discardTitle = editingExisting ? DISCARD_CHANGES : 'Discard this wine?'
  const discardMessage = () =>
    hasEntered() ? ENTERED_NOT_SAVED : `This wine isn't in your ${wishlistForm ? 'wishlist' : 'cellar'} yet.`

  // A save is out: one at a time, and the form stays put so a refusal can be said on it.
  const sendingRef = useRef(false)
  /** The same, to show: only once the answer is slow, so a quick save looks as before. */
  const [saving, setSaving] = useState(false)

  const sheet = useSheetDismiss<HTMLFormElement>({
    onClose: finishClose,
    locked: saving,
    canClose: async () =>
      !sendingRef.current &&
      (!hasUnsavedInput() || askDiscard(discardTitle, discardMessage())),
  })
  const closeSheet = sheet.close
  useTabTap({
    close: finishClose,
    slideClose: () => void sheet.close(true),
    // A scan on its way would be lost, and may have used a free one.
    busy: () => sendingRef.current || scanState === 'scanning',
    unsaved: () => !sheet.closing && hasUnsavedInput(),
    discardTitle,
    discardMessage,
  })

  useEffect(() => {
    return () => releaseKeyboardFrameSoon()
  }, [])

  useEffect(() => {
    return () => {
      if (labelPhotoRef.current) URL.revokeObjectURL(labelPhotoRef.current)
      labelPhotoRef.current = null
    }
  }, [])

  /** Shows the scanned wine: what was read, beside the picture it was read from. */
  function showReadWine(check: LabelScanField[], named: boolean) {
    if (labelPhotoRef.current) URL.revokeObjectURL(labelPhotoRef.current)
    labelPhotoRef.current = scannedFileRef.current ? URL.createObjectURL(scannedFileRef.current) : null
    setLabelPhoto(labelPhotoRef.current)
    setCheckFields(check)
    setCheckAsked(check.length > 0)
    // Nothing to show it by: its fields come up instead, so what was read is still in sight.
    setFixing(!named)
    setWineRead(true)
  }

  useEffect(() => {
    if (!autoOpenScan || initial) return
    const t = window.setTimeout(() => scanInputRef.current?.click(), 120)
    return () => window.clearTimeout(t)
  }, [autoOpenScan, initial])

  // No dependencies: `handleScanFile` is new on every render, and the photo can be taken only once.
  useEffect(() => {
    const file = scanPhoto?.take(userId)
    // For a wine that is already filled in there is nothing to read: the photo is only used up.
    if (file && !initial) void handleScanFile(file)
  })

  const accountRef = useRef(userId)
  useEffect(() => {
    if (accountRef.current === userId) return
    accountRef.current = userId
    // A photo waiting for an answer or a retry is used up too.
    setAsking(null)
    setScanRetryFile(null)
  }, [userId])

  useEffect(() => {
    if (!userId || !signedIn || !cloudConfigured) {
      setAcceptedFriends([])
      return
    }
    // Those already here stay; they load when the connection is back.
    if (cantConnect) return
    let cancelled = false
    fetchFriendships(userId)
      .then((rows) => {
        if (cancelled) return
        const list = rows
          .filter((f) => f.status === 'accepted' && f.friend)
          .map((f) => f.friend as FriendProfile)
        setAcceptedFriends(list)
      })
      .catch(() => {
        if (!cancelled) setAcceptedFriends([])
      })
    return () => {
      cancelled = true
    }
  }, [userId, signedIn, cloudConfigured, cantConnect])

  function onFormKeyDown(e: ReactKeyboardEvent<HTMLFormElement>) {
    if (e.key === 'Tab') {
      const focusable = [...e.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')].filter(
        (el) => !el.hasAttribute('disabled') && el.tabIndex >= 0 && el.getClientRects().length > 0,
      )
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
      return
    }
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    if (e.target instanceof HTMLSelectElement) {
      e.preventDefault()
      return
    }
    if (!isTextField(e.target) || e.target instanceof HTMLTextAreaElement) return
    if (focusNextTextField(e.target, e.currentTarget)) e.preventDefault()
  }

  function parseOptionalPrice(raw: string): number | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const value = Number(trimmed)
    if (!Number.isFinite(value) || value <= 0) return null
    return value
  }

  const recentDrinkPlaces = useMemo(() => {
    const seen = new Set<string>()
    const places: string[] = []
    for (const wine of [...cellarWines].sort((a, b) => b.addedAt - a.addedAt)) {
      const place = wine.purchasedAt.trim()
      const key = place.toLowerCase()
      if (!place || seen.has(key)) continue
      seen.add(key)
      places.push(place)
      if (places.length === 4) break
    }
    return places
  }, [cellarWines])

  const nightOf = normalizeTriedOn(triedOn)
  const tonight = isoDateFromLocal(new Date())
  const nightCompanions = useMemo(
    () =>
      wishlistForm
        ? []
        : sameNightCompanions(triedCellar, {
            id: initial?.id,
            triedOn: nightOf,
            purchasedAt,
          }),
    [wishlistForm, triedCellar, initial?.id, nightOf, purchasedAt],
  )
  const weekCompanions = useMemo(
    () =>
      wishlistForm
        ? []
        : sameWeekCompanions(triedCellar, {
            id: initial?.id,
            triedOn: nightOf,
            purchasedAt,
            type,
          }),
    [wishlistForm, triedCellar, initial?.id, nightOf, purchasedAt, type],
  )
  const nightCompanionKey = [...nightCompanions, ...weekCompanions]
    .map((companion) => companion.id)
    .join('|')

  useEffect(() => {
    setNightNote(null)
    setNightPicks({})
  }, [nightCompanionKey])

  function chooseNightCompanion(companionId: string, pick: NightPick) {
    const companion = [...nightCompanions, ...weekCompanions].find(
      (item) => item.id === companionId,
    )
    if (!companion || !nightOf) return
    const next = enjoymentAfterNightPick(ratingEnjoyment, companion.enjoyment, pick)
    setNightNote(
      sameNightNote({
        previous: ratingEnjoyment,
        next,
        otherName: companion.name,
        pick,
        tonight: nightOf === tonight,
        otherDayLabel:
          companion.when === 'week' ? companionDayLabel(companion.day, tonight) : undefined,
      }),
    )
    setRatingEnjoyment(next)
    setNightPicks((current) => ({ ...current, [companion.id]: pick }))
  }

  const previewRank = useMemo(
    () =>
      compositeScore(
        {
          ratingEnjoyment,
          ratingValue: ratingValue > 0 ? ratingValue : null,
        },
        rankingPreference,
      ),
    [ratingEnjoyment, ratingValue, rankingPreference],
  )

  // How they'd probably rate it, from their other wines. New bottles only:
  // once it is rated, the real score is what matters.
  const prediction = useMemo(() => {
    if (editingExisting && !promoteFromWishlist) return null
    if (name.trim().length < 3) return null
    return predictScore({ name, winery, varietal, region, type }, triedCellar, rankingPreference, tastePrior)
  }, [editingExisting, promoteFromWishlist, name, winery, varietal, region, type, triedCellar, rankingPreference, tastePrior])

  // What friends thought of this bottle, its winery or its style. New bottles
  // only, like the prediction.
  const friendRatings = useMemo(() => {
    if (editingExisting && !promoteFromWishlist) return null
    if (name.trim().length < 3) return null
    return findFriendRatings({ name, winery, varietal, region }, friendWines)
  }, [editingExisting, promoteFromWishlist, name, winery, varietal, region, friendWines])

  const regionSuggestions = useMemo(
    () =>
      suggestRegions({
        name,
        winery,
        varietal,
        region,
      }),
    [name, winery, varietal, region],
  )

  const journeyHints = useMemo(() => {
    if (wishlistForm) return []
    return journeyFormHints({ region, varietal }, cellarWines, completedJourneys, {
      excludeWineId: initial?.id,
    })
  }, [wishlistForm, region, varietal, cellarWines, completedJourneys, initial?.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSheet])

  useEffect(() => {
    if (typeTouched) return
    setType(guessWineType(name, winery, varietal, region) ?? null)
  }, [name, winery, varietal, region, typeTouched])

  useEffect(() => {
    if (tasteTouched) return
    // No type, no typical profile: any would be a guess at a colour (#537).
    const { taste: reference, basedOn } = type ? lookupTaste(varietal, name, type) : { taste: {}, basedOn: '' }
    setTaste(reference)
    setTasteBasedOn(basedOn)
  }, [varietal, name, type, tasteTouched])

  function applyScan(scan: ScanResult, mode: 'ai' | 'basic' | 'fallback', uncertain: LabelScanField[] = []) {
    const found: string[] = []
    // Prefill only; never overwrite something the user already typed.
    if (scan.name && !name.trim()) {
      setName(scan.name)
      found.push('name')
    }
    if (scan.winery && !winery.trim()) {
      setWinery(scan.winery)
      found.push('winery')
    }
    if (scan.vintage && !vintage) {
      setVintage(String(scan.vintage))
      found.push('vintage')
    }
    if (scan.region && !region.trim()) {
      setRegion(scan.region)
      found.push('region')
    }
    const keptType = initial ? type : tappedTypeRef.current
    const scanned = labelTypeAndGrape({ scan, fromAi: mode === 'ai', keptType, hasGrape: Boolean(varietal.trim()) })
    if (!initial && scanned.type) {
      setType(scanned.type)
      // The label said what it is. Keep it unless the person changes it.
      setTypeTouched(true)
      if (scanned.type !== type) found.push('type')
    }
    if (scanned.varietal) {
      setVarietal(scanned.varietal)
      found.push('varietal')
    }
    // Only flag what this scan actually filled in.
    // A type the scan states again stays marked, though it changed nothing.
    const unsure = uncertain.filter((field) => found.includes(field) || (field === 'type' && !initial && scanned.type != null))
    setUnsureFields(unsure)
    // The on-device reader makes a name out of stray letters too: there it counts only when it is one already in the form.
    const typed = [name, winery].map((each) => each.trim().toLowerCase())
    const readName = [scan.name, scan.winery].some((each) => each && (mode === 'ai' || typed.includes(each.toLowerCase())))
    const read = readName || scan.vintage || scan.region || scan.varietal || scan.type
    if (found.length === 0 && unsure.length === 0 && read) {
      // It was read, but the form has everything it says already.
      setScanState('done')
      showReadWine([], Boolean(name.trim()))
      setScanSummary('The scan had nothing to add to what you entered.')
    } else if (found.length === 0 && unsure.length === 0) {
      setScanState('failed')
      setScanSummary("Couldn't read anything useful — try a straighter, closer photo in good light.")
    } else {
      setScanState('done')
      readRef.current = !hasEnteredRef.current()
      showReadWine(unsure, Boolean(scan.name || name.trim()))
      // The form stays at the top, on the wine that was read (#951).
      setScanSummary(
        mode === 'ai'
          ? unsure.length > 0
            ? labelScanSummary(found, unsure)
            : 'Filled in from AI label scan.'
          : mode === 'fallback'
            ? `Basic scan on this phone: updated ${found.join(', ')}.`
            : "Read from the label on this phone. Check it's right.",
      )
    }
  }

  async function runBasicScan(file: File, fallback = false) {
    setScanMode('basic')
    setScanState('scanning')
    setScanPct(0)
    setScanSummary('')
    setScanFailure(null)
    setScanFallback(fallback)
    setUnsureFields([])
    const { scanLabel } = await import('../scanner')
    applyScan(await scanLabel(file, setScanPct), fallback ? 'fallback' : 'basic')
  }

  /** "Use basic scan" after a network failure: the person chose it (#334). */
  async function runBasicFallback(file: File) {
    track({ name: 'scan_fallback_basic', props: { kind: 'label' } })
    try {
      await runBasicScan(file, true)
      const freeLeft = freeScansAfterBasicFallback(freeScans ?? 0, Boolean(pro))
      if (freeLeft != null) setFreeScansLeft(userId, freeLeft)
    } catch {
      setScanState('failed')
      setScanSummary('Scanning failed on this device. You can still enter the wine manually.')
    }
  }

  /** The AI request couldn't reach the server. Nothing is counted on this phone. `scanKept`: the server doesn't count it either (#957). */
  function showNetworkFailure(file: File, online: boolean, scanKept = false) {
    showFailure(file, labelNetworkFailure(online, scanKept))
  }

  function showFailure(file: File, failure: ScanFailure) {
    setScanState('failed')
    setScanSummary('')
    setScanRetryFile(file)
    setScanFailure(failure)
  }

  /** `retry`: from "Try again", which never becomes a basic scan by itself (#957). */
  async function runAiScan(file: File, retry = false) {
    const preview = URL.createObjectURL(file)
    setAiPreviewUrl(preview)
    setScanMode('ai')
    setScanState('scanning')
    setScanPct(15)
    setScanSummary('')
    setScanRetryFile(null)
    setScanFailure(null)
    setScanFallback(false)
    setUnsureFields([])
    const controller = new AbortController()
    scanAbortRef.current = controller
    /** The server has read the photo, so what fails from here on is the app. */
    let answered = false
    const scanId = crypto.randomUUID()
    const freeBefore = freeScansLeft(userId)
    /** This scan wasn't shown: asks for it back, and is true when it is certain not to count (#957). Pro doesn't use the free scans. */
    const giveBack = async (reason: string) =>
      !pro && userId !== undefined && (await giveBackScan(userId, { id: scanId, kind: 'label', reason }, freeBefore))
    try {
      const { label, remaining } = await scanLabelWithAi(file, controller.signal, scanId, userId)
      if (controller.signal.aborted) return
      answered = true
      if (!pro) setFreeScansLeft(userId, remaining)
      track({ name: 'label_scan_completed', props: { pro: Boolean(pro) } })
      setScanPct(100)
      aiScanBaselineRef.current = baselineFromAiLabel(label)
      applyScan(aiLabelToScanResult(label), 'ai', label.uncertain)
    } catch (err) {
      // Cancelled: the form is already back as it was.
      if (controller.signal.aborted) return
      const online = isOnline()
      const unreadable = err instanceof LabelScanError ? err.unreadable : undefined
      if (err instanceof LabelScanError && !unreadable) {
        if (err.code === 'not_configured') {
          await runBasicScan(file)
          return
        }
        if (err.code === 'quota_exceeded') {
          setScanState('failed')
          setScanSummary('No AI label scans left this month.')
          return
        }
        if (err.code === 'pro_required' || err.code === 'auth_required') {
          if (err.code === 'pro_required') setFreeScansLeft(userId, 0)
          if (retry && err.code === 'pro_required' && !pro) showFailure(file, labelNoneLeftFailure())
          else await runBasicScan(file)
          return
        }
        // Before the card is chosen, so it doesn't say none are left when the server has released this one.
        if (!pro && userId && !err.lost && requestUsedNoScan(err)) {
          await recountScans(userId)
          if (controller.signal.aborted) return
        }
        if (isLabelNetworkError(err.code, online)) {
          const kept = err.lost ? await giveBack(labelNetworkFailure(online).reason) : requestUsedNoScan(err)
          if (!controller.signal.aborted) showNetworkFailure(file, online, kept)
          return
        }
        const failure = labelRequestFailure(err)
        if (err.lost) {
          failure.scanKept = await giveBack('error')
          if (controller.signal.aborted) return
        }
        showFailure(file, failure)
        return
      }
      console.warn('Label scan failed', err)
      if (answered || unreadable) {
        if (unreadable?.remaining !== undefined && !pro) setFreeScansLeft(userId, unreadable.remaining)
        const kept = await giveBack('app_error')
        if (!controller.signal.aborted) showFailure(file, labelAppFailure(kept))
        return
      }
      if (isLabelNetworkError(undefined, online)) {
        showNetworkFailure(file, online, true)
        return
      }
      showFailure(file, labelRequestFailure(null))
    } finally {
      if (scanAbortRef.current === controller) scanAbortRef.current = null
      URL.revokeObjectURL(preview)
      setAiPreviewUrl(null)
    }
  }

  /** Scans that wait to be given back go first, so this one starts from the real count (#957). False when cancelled meanwhile. */
  async function settleReturns(account: string): Promise<boolean> {
    const controller = new AbortController()
    scanAbortRef.current = controller
    setScanMode('ai')
    setScanState('scanning')
    setScanPct(5)
    await settleScanReturns(account)
    if (scanAbortRef.current === controller) scanAbortRef.current = null
    return !controller.signal.aborted
  }

  async function handleScanFile(file: File, retry = false) {
    const consent = aiScanConsent(userId)
    if (!pro && userId && consent === 'allowed' && scanReturnsWaiting(userId)) {
      if (!(await settleReturns(userId))) return
      // Closed meanwhile: the photo isn't sent for a form that is gone.
      if (!mounted.current || accountRef.current !== userId) return
    }
    // As it is now: a scan may just have been given back.
    const aiAvailable = signedIn && cloudConfigured && (pro || freeScansLeft(userId) !== 0)
    scannedFileRef.current = file
    try {
      if (aiAvailable && consent === 'off') {
        setScanRetryFile(null)
        await runBasicScan(file)
      } else if (aiAvailable && !isOnline()) {
        // No connection: say so now. The photo never leaves the phone.
        showNetworkFailure(file, false, true)
      } else if (aiAvailable && consent !== 'allowed') {
        // Nothing is sent before a yes. The photo waits here for the answer.
        setAsking({ userId, file })
      } else if (aiAvailable) {
        await runAiScan(file, retry)
      } else if (retry && signedIn && cloudConfigured) {
        showFailure(file, labelNoneLeftFailure())
      } else {
        await runBasicScan(file)
      }
    } catch {
      setScanState('failed')
      setScanSummary('Scanning failed on this device. You can still enter the wine manually.')
    }
  }

  function answerAiScan(answer: AiScanAnswer | null) {
    setAsking(null)
    // Closed without an answer, or someone else is signed in now: as if it was never asked.
    if (!asking || !answer || !userId || asking.userId !== userId) return
    chooseAiScan(userId, answer === 'allow', { from: 'sheet', kind: 'label' })
    if (asking.file) void handleScanFile(asking.file)
    else if (answer === 'allow') showToast(AI_SCAN_CONSENT_COPY.turnedOn)
  }

  /** Scroll just enough that every type, and the line under them, is in view above the pinned button. */
  function showTypeChoices(behavior: ScrollBehavior) {
    if (formBodyRef.current && typeFieldRef.current) showInScrollBox(formBodyRef.current, typeFieldRef.current, behavior)
  }

  // A menu wine of unknown type opens this form to be asked, so the choices can't start out cut off.
  useLayoutEffect(() => {
    if (askType && formBodyRef.current && typeFieldRef.current) return showWhileOpening(formBodyRef.current, typeFieldRef.current)
  }, [askType])

  // A wine they've had and not scored yet: the score is what's missing, so the form opens on it (#939).
  useLayoutEffect(() => {
    if (awaitsRating && !openAt && formBodyRef.current && ratingRef.current) return showWhileOpening(formBodyRef.current, ratingRef.current)
  }, [awaitsRating, openAt])

  // "Write a note" and "Add a photo" on a wine's details come straight to that part (#1015).
  useLayoutEffect(() => {
    if (!openAt || !formBodyRef.current || !openAtRef.current) return
    if (openAt === 'note') noteRef.current?.focus({ preventScroll: true })
    return showWhileOpening(formBodyRef.current, openAtRef.current)
  }, [openAt])

  function showScore() {
    const [body, part] = [formBodyRef.current, ratingRef.current]
    if (!body || !part) return
    showInScrollBox(body, part, 'auto')
    part.querySelector<HTMLElement>('[role=slider]')?.focus({ preventScroll: true })
  }

  function reportError(message: string) {
    setError(message)
    window.requestAnimationFrame(() => {
      const body = formBodyRef.current
      if (!body) return
      if (message === PICK_A_TYPE) {
        showTypeChoices('smooth')
        return
      }
      if (!name.trim()) {
        body.scrollTo({ top: 0 })
        nameInputRef.current?.focus()
        return
      }
      if (noteRef.current) showInScrollBox(body, noteRef.current, 'smooth')
    })
  }

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function send(wine: Wine) {
    if (sendingRef.current) return
    sendingRef.current = true
    setError('')
    const slow = window.setTimeout(() => setSaving(true), SHOW_SAVING_MS)
    let problem: string | void
    try {
      problem = await onSave(wine, { labelScanned: scanState === 'done' })
    } finally {
      window.clearTimeout(slow)
      sendingRef.current = false
      setSaving(false)
    }
    if (!problem) return
    // Closed while it was on its way: the form can't say it.
    if (mounted.current) setError(problem)
    else showError(problem)
  }

  /** A value the phone won't take, in any line that was opened: brings it into view and says what is wrong. */
  function refused(part: HTMLElement): boolean {
    // Each wrong one says so as it is checked, and the closed line it is in opens (`onInvalidCapture`).
    const [field] = [...part.querySelectorAll<HTMLInputElement>('input, select, textarea')].filter((each) => !each.checkValidity())
    if (!field) return false
    setWrong({ field })
    setError(fieldProblem(field))
    return true
  }

  // After its line has opened and the message has taken its room.
  useLayoutEffect(() => {
    const body = formBodyRef.current
    if (!wrong || !body) return
    showInScrollBox(body, wrong.field.closest<HTMLElement>('.field, .repeat-pour-row') ?? wrong.field, 'auto')
    wrong.field.focus({ preventScroll: true })
  }, [wrong])

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    // A second tap would meet its own wine as a duplicate, or send it twice.
    if (sendingRef.current) return
    if (refused(e.currentTarget)) return
    if (!name.trim()) {
      reportError('Give the wine a name.')
      return
    }
    if (!type) {
      reportError(PICK_A_TYPE)
      return
    }
    if (containsBlockedPhrase(notes)) {
      setNoteOpen(true)
      reportError(CONTENT_REJECTED_MESSAGE)
      return
    }
    const wine = applyCompositeRating(
      {
        id: editingExisting ? initial!.id : crypto.randomUUID(),
        name: name.trim(),
        winery: winery.trim(),
        vintage: vintage ? Number(vintage) : null,
        type,
        varietal: varietal.trim(),
        region: region.trim(),
        ...resolveWinePrices({
          glassPrice: parseOptionalPrice(glassPrice),
          bottlePrice: parseOptionalPrice(bottlePrice),
        }),
        ratingEnjoyment: wishlistForm ? 0 : ratingEnjoyment,
        ratingValue: !wishlistForm && ratingValue > 0 ? ratingValue : null,
        ratingBuyAgain: !wishlistForm ? (initial?.ratingBuyAgain ?? null) : null,
        rating: 0,
        notes: notes.trim(),
        tastingTags: wishlistForm
          ? []
          : pro
            ? tastingTags
            : tastingTags.filter((id) => catalogTags(false).some((t) => t.id === id)),
        withFriendIds: wishlistForm ? [] : normalizeWithFriendIds(withFriendIds),
        // Answers to "Which did you like more?" still standing at save. Moving
        // the rating slider clears them, so these match the saved score.
        comparedWithIds: mergeComparedWithIds(
          editingExisting ? initial!.comparedWithIds : [],
          wishlistForm ? [] : Object.keys(nightPicks),
          editingExisting ? initial!.id : undefined,
        ),
        purchasedAt: purchasedAt.trim(),
        triedOn: wishlistForm ? null : triedOn,
        pours: wishlistForm ? [] : normalizePours(pours),
        photos: wishlistForm ? [] : photos,
        taste: wishlistForm ? {} : taste,
        tasteSource: wishlistForm ? undefined : tasteTouched ? 'custom' : 'typical',
        status: wishlistForm ? 'wishlist' : 'tried',
        addedAt: editingExisting ? initial!.addedAt : Date.now(),
      },
      rankingPreference,
    )
    if (
      aiScanBaselineRef.current &&
      scanMode === 'ai' &&
      signedIn &&
      cloudConfigured &&
      !wishlistForm
    ) {
      reportLabelScanCorrection(aiScanBaselineRef.current, {
        name: wine.name,
        winery: wine.winery,
        vintage: wine.vintage,
        varietal: wine.varietal,
        region: wine.region,
        type: wine.type,
      })
      aiScanBaselineRef.current = null
    }
    const checkingNewTried = !wishlistForm && (!editingExisting || initial?.status === 'wishlist')
    if (checkingNewTried && !allowDuplicateRef.current) {
      const match = findCellarDuplicate(cellarWines, wine)
      if (match) {
        pendingWineRef.current = wine
        setDuplicate(match)
        return
      }
    }
    allowDuplicateRef.current = false
    setDuplicate(null)
    void send(wine)
  }

  function recordAgain(triedOnAgain: string | null) {
    if (!duplicate) return
    const date = normalizeTriedOn(triedOnAgain)
    // As it is now: its dates may have changed since it was matched, by an Undo (#1015).
    const wine = cellarWines.find((each) => each.id === duplicate.id) ?? duplicate
    void send({
      ...wine,
      pours: [...normalizePours(wine.pours), { triedOn: date }],
    })
  }

  const modalTitle = promoteFromWishlist
    ? 'Mark as tried'
    : editingExisting
      ? 'Edit wine'
      : 'Add wine'

  const destinationHint = wishlistForm
    ? editingExisting
      ? 'On your want-to-try list'
      : 'To your want-to-try list'
    : editingExisting
      ? null
      : 'To your cellar'

  const submitLabel = promoteFromWishlist
    ? 'Save to cellar'
    : editingExisting
      ? 'Save changes'
      : wishlistForm
        ? 'Save to try'
        : 'Add to cellar'

  const aiScanning = scanState === 'scanning' && scanMode === 'ai'

  const readable = !initial
  /** The scan's answer as a wine. Without a name there is nothing to confirm, so the fields stay. */
  const showWine = wineRead && !fixing && name.trim() !== ''
  const makerLine = [winery.trim(), vintage.trim()].filter(Boolean).join(', ')
  const placeLine = [varietal.trim(), region.trim()].filter(Boolean).join(' from ')
  const marked = unsureFields.length > 0
  /** The label's fields shown under the name. The others are in More details. */
  const upFields = LABEL_FIELDS.filter((field) => wineRead && (fixing || checkFields.includes(field)))
  const scanLine = !checkAsked ? scanSummary : marked ? labelScanSummary([], unsureFields) : 'Filled in from AI label scan, checked by you.'
  const detailFields = LABEL_FIELDS.filter((field) => !upFields.includes(field))
  const likelyLocked = !pro && !prediction?.fromQuiz
  const showTypes = !type || typesOpen || isUnsure('type')
  const showNote = noteOpen || notes.trim() !== ''
  const showPhotos = !wishlistForm && (photosOpen || photos.length > 0)

  function openNote() {
    setNoteOpen(true)
    window.requestAnimationFrame(() => noteRef.current?.focus())
  }

  const priceSummary = (() => {
    const [glass, bottle] = [parseOptionalPrice(glassPrice), parseOptionalPrice(bottlePrice)]
    return [
      glass != null && `$${glass} glass`,
      bottle != null && `$${bottle} bottle`,
      ratingValue > 0 && `value ${formatScoreOutOf(ratingValue)}`,
    ].filter(Boolean).join(', ')
  })()

  // What is filled in under "More details". A scanned wine already says its own above.
  const detailsSummary = (() => {
    const label = showWine ? [] : [winery.trim(), vintage.trim(), varietal.trim(), region.trim()]
    const filled = [...label, purchasedAt.trim(), priceSummary].filter(Boolean)
    if (filled.length > 0) return filled.join(', ')
    const own = wishlistForm ? ['price', 'where'] : ['price', 'where', 'when', 'taste']
    const words = (showWine ? own : ['winery', 'vintage', 'grape', 'region', ...own]).join(', ')
    return words[0].toUpperCase() + words.slice(1)
  })()

  const withNames = acceptedFriends.filter((friend) => withFriendIds.includes(friend.id)).map((friend) => friendDisplayLabel(friend))

  const nameLabel = (
    <label htmlFor="wine-name">
      Wine name{isUnsure('name') && <UnsureTag />}
    </label>
  )
  const labelField: Record<LabelField, () => ReactNode> = {
    winery: () => (
      <label className={`field is-winery${isUnsure('winery') ? ' unsure' : ''}`}>
            <span>
              Winery{isUnsure('winery') && <UnsureTag />}
            </span>
        <input
          value={winery}
          onChange={(e) => {
            setWinery(e.target.value)
            clearUnsure('winery')
          }}
          placeholder="e.g. Marchesi di Barolo"
          enterKeyHint="next"
          autoComplete="organization"
        />
      </label>
    ),
    vintage: () => (
      <label className={`field is-vintage${isUnsure('vintage') ? ' unsure' : ''}`}>
            <span>
              Vintage{isUnsure('vintage') && <UnsureTag />}
            </span>
        <input
          type="number"
          name="vintage"
          inputMode="numeric"
          min="1900"
          max="2100"
          value={vintage}
          onChange={(e) => {
            setVintage(e.target.value)
            clearUnsure('vintage')
          }}
          placeholder="e.g. 2019"
          enterKeyHint="next"
        />
      </label>
    ),
    varietal: () => (
      <label className={`field is-varietal${isUnsure('varietal') ? ' unsure' : ''}`}>
            <span>
              Grape{isUnsure('varietal') && <UnsureTag />}
            </span>
        <VarietalSelect
          value={varietal}
          wineType={type}
          onChange={(value) => {
            setVarietal(value)
            clearUnsure('varietal')
          }}
        />
      </label>
    ),
    region: () => (
      <label className={`field is-region${isUnsure('region') ? ' unsure' : ''}`}>
            <span>
              Region{isUnsure('region') && <UnsureTag />}
            </span>
        <RegionPicker
          value={region}
          onChange={(value) => {
            setRegion(value)
            clearUnsure('region')
          }}
          onDraft={noteDraft('region')}
          suggestionChips={regionSuggestions.length > 0 && !region.trim() ? regionSuggestions : []}
        />
        {journeyHints.length > 0 && (
          <ul className="journey-form-hints">
            {journeyHints.map((hint) => (
              <li className="journey-form-hint" key={hint.id}>
                <span className="journey-form-hint-icon" aria-hidden="true">
                  <MilestoneGlyph icon={hint.icon} />
                </span>
                <span className="journey-form-hint-line">{hint.line}</span>
              </li>
            ))}
          </ul>
        )}
      </label>
    ),
  }
  const labelFields = (fields: readonly LabelField[]) => fields.map((field) => <Fragment key={field}>{labelField[field]()}</Fragment>)

  return (
    <div
      className={`modal-backdrop wine-form-backdrop${sheet.closingClass}`}
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return
        // The dimmed margin is not a way out. A tap there only puts the
        // keyboard away. Save and Cancel are the ways off this screen.
        if (isTextField(document.activeElement)) dismissKeyboard()
      }}
    >
      <ScanPourOverlay
        open={aiScanning}
        variant="label"
        previewUrl={aiPreviewUrl}
        onCancel={() => {
          scanAbortRef.current?.abort()
          scanAbortRef.current = null
          setScanState('idle')
          setScanSummary('')
        }}
      />
      {asking && <AiScanConsentSheet kind="label" onAnswer={answerAiScan} />}
      <form
        ref={sheet.sheetRef}
        className={`modal wine-form-modal${wrong ? ' has-wrong-field' : ''}`}
        // Checked by `refused`: the phone's own check can't point at a field in a closed line, and then says nothing.
        noValidate
        onSubmit={handleSubmit}
        onInput={() => {
          if (!wrong) return
          setWrong(null)
          setError('')
        }}
        onKeyDown={onFormKeyDown}
      >
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <div className="modal-header" {...sheet.dragHandleProps}>
          <div className="modal-header-titles">
            <h2>{modalTitle}</h2>
            {destinationHint && (
              <p className="modal-destination-hint">{destinationHint}</p>
            )}
          </div>
          <CloseButton onClick={() => void sheet.close()} disabled={saving} />
        </div>

        <div
          className="wine-form-body"
          ref={formBodyRef}
          // Nothing typed now would be in the wine that is on its way.
          inert={saving}
          onScroll={() => {
            if (!shouldDismissKeyboardOnScroll()) return
            dismissKeyboard()
          }}
          onPointerDown={(e) => {
            if (!(e.target instanceof Element)) return
            if (e.target.closest('input, textarea, select, button, a, label')) return
            if (!isTextField(document.activeElement)) return
            dismissKeyboard()
          }}
        >
          <div className={readable ? 'scan-box' : undefined}>
            {scanFailure && scanState === 'failed' && scanRetryFile ? (
              <ScanFailedCard
                ref={failedCardRef}
                failure={failureOnPlan(scanFailure, Boolean(pro), freeScans, returnPending)}
                showScanKept={!pro}
                // An app failure or a refusal says nothing against this photo.
                anotherPhotoWithBasic={scanFailure.reason === 'offline' || scanFailure.reason === 'network_error'}
                onAnotherPhoto={() => scanInputRef.current?.click()}
                onRetrySame={() => void handleScanFile(scanRetryFile, true)}
                onBasicScan={() => void runBasicFallback(scanRetryFile)}
              />
            ) : scanFallback && scanSummary && scanState === 'failed' ? (
              // The basic read on this phone failed: retrying would only show the offline card again.
              <ScanFailedCard
                failure={basicReadFailure(scanSummary)}
                showScanKept={false}
                onAnotherPhoto={() => scanInputRef.current?.click()}
              />
            ) : scanSummary && scanState === 'failed' && (
              <p className="scan-summary failed">{scanSummary}</p>
            )}
            {showWine && (
              <div className="read-wine">
                {labelPhoto && (
                  <img
                    className="read-wine-photo"
                    src={labelPhoto}
                    alt="The label you scanned"
                    onError={() => setLabelPhoto(null)}
                  />
                )}
                <div className="read-wine-copy">
                  <h3>{name.trim()}</h3>
                  {makerLine && <p>{makerLine}</p>}
                  {placeLine && <p>{placeLine}</p>}
                </div>
              </div>
            )}
            <div className={`name-head${showWine ? ' is-read' : ''}`}>
              {showWine ? (
                scanState === 'done' && scanSummary ? (
                  <p className={`scan-summary${marked ? ' unsure' : ''}`}>{scanLine}</p>
                ) : (
                  <span />
                )
              ) : (
                nameLabel
              )}
              {readable && (
                <button
                  type="button"
                  className="link-btn scan-btn"
                  disabled={scanState === 'scanning'}
                  onClick={() => scanInputRef.current?.click()}
                >
                  {scanState === 'scanning' ? (
                    scanMode === 'ai' ? (
                      'Scanning…'
                    ) : (
                      `Reading label… ${scanPct}%`
                    )
                  ) : (
                    <>
                      <IconCamera size={18} /> {wineRead ? 'Scan again' : 'Scan the label'}
                    </>
                  )}
                </button>
              )}
            </div>
            {readable && (
              <input
                ref={scanInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleScanFile(file)
                  e.target.value = ''
                }}
              />
            )}
            <div
              className={`field name-field${isUnsure('name') ? ' unsure' : ''}`}
              hidden={showWine && !checkFields.includes('name')}
            >
              {showWine && nameLabel}
              <input
                ref={nameInputRef}
                id="wine-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  clearUnsure('name')
                  if (e.target.value.trim()) {
                    setError((current) => (current === 'Give the wine a name.' ? '' : current))
                  }
                }}
                placeholder="e.g. Barolo Riserva"
                enterKeyHint="done"
                autoComplete="off"
                aria-invalid={error === 'Give the wine a name.' || undefined}
              />
            </div>
            {readable && (
              <>
                {!showWine && scanSummary && scanState === 'done' && <p className="scan-summary">{scanLine}</p>}
                {aiOff && scanMode === 'basic' && (scanState === 'done' || scanState === 'failed') && (
                  <AiScanOffLine className="scan-summary" onTurnOn={() => setAsking({ userId })} />
                )}
            {!pro && signedIn && cloudConfigured && onUpgrade && !aiAvailable && scanMode === 'basic' && !scanFallback && !scanFailure &&
                  (scanState === 'done' || scanState === 'failed') && (
                    <p className="scan-summary">
                      <button type="button" className="link-btn" onClick={() => onUpgrade('label_scan')}>
                        Try AI label scan with Pro
                      </button>{' '}
                      for more accurate details.
                    </p>
                  )}
            {!pro && signedIn && cloudConfigured && aiAvailable && !aiOff && freeScans !== null && (scanState === 'idle' ||
                    // After a basic read, someone with free scans is told so, not offered Pro.
                    (scanMode === 'basic' && !scanFallback && !scanFailure && scanState !== 'scanning')) && (
                    <p className="scan-summary">
                      {freeScans} free AI scan{freeScans === 1 ? '' : 's'} left, for labels, menus and shelves.
                    </p>
                  )}
              </>
            )}
          </div>

        {upFields.length > 0 && (
          <div ref={upFieldsRef} className={`label-fields${fixing ? '' : ' is-check'}`}>{labelFields(upFields)}</div>
        )}

          <div ref={typeFieldRef} className={`field type-field${showTypes ? ' open' : ''}${isUnsure('type') ? ' unsure' : ''}`}>
          <span id="wine-type-label">
            Type{isUnsure('type') && <UnsureTag />}
          </span>
            <div className="type-line">
              <div className="type-chips" role="radiogroup" aria-labelledby="wine-type-label" aria-describedby="wine-type-hint">
                {WINE_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={type === t}
                    hidden={!showTypes && type !== t}
                    className={`type-chip${type === t ? ` selected ${wineTypePillClass(t)}` : ''}`}
                    onClick={() => {
                      // Known already, so only this one shows: a tap brings back the rest.
                      if (!showTypes && type === t) {
                        setTypesOpen(true)
                        return
                      }
                      setTypesOpen(false)
                      setType(t)
                      tappedTypeRef.current = t
                      setTypeTouched(true)
                      clearUnsure('type')
                      setVarietal((current) => (varietalFitsType(current, t) ? current : ''))
                      setError((current) => (current === PICK_A_TYPE ? '' : current))
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {!showTypes && (
                <button type="button" className="link-btn type-change" aria-expanded={false} onClick={() => setTypesOpen(true)}>
                  Change type
                </button>
              )}
              {wineRead && (
                <button
                  type="button"
                  className={`${marked && showWine ? 'btn ghost' : 'link-btn'} read-wine-fix`}
                  onClick={() => {
                    // These fields go away now, so a year that can't be right is said here.
                    if (upFieldsRef.current && refused(upFieldsRef.current)) return
                    if (fixing || checkFields.length > 0) {
                      setUnsureFields([])
                      setCheckFields([])
                      setFixing(false)
                    } else setFixing(true)
                  }}
                >
                  {fixing ? 'Done' : checkFields.length > 0 ? (marked ? 'Looks right' : 'Done') : 'Fix details'}
                </button>
              )}
            </div>
            {!type && (error === PICK_A_TYPE || name.trim()) && (
              <p
                id="wine-type-hint"
                className={`form-rating-hint${error === PICK_A_TYPE ? ' field-error' : ''}`}
                role={error === PICK_A_TYPE ? 'alert' : undefined}
              >
                {error === PICK_A_TYPE ? `${PICK_A_TYPE} ` : askType ? "We couldn't tell. " : ''}
                {askType ? TYPE_HELP : error === PICK_A_TYPE ? '' : "Tap the type. We couldn't tell from the name."}
              </p>
            )}
          </div>

          {!wishlistForm && (
            <div className="form-ratings-quick" ref={ratingRef}>
              <ScoreSlider
                value={ratingEnjoyment}
                onChange={(value) => {
                  setRatingEnjoyment(value)
                  setNightNote(null)
                  setNightPicks({})
                }}
                label="Enjoyment"
                likely={prediction && !prediction.alreadyRated && !likelyLocked ? prediction.score : undefined}
                beside={
                  <>
                    <p className="score-question">How much did you enjoy it?</p>
                    <p className="form-rating-hint">
                      {ratingEnjoyment > 0 ? 'Tap the number to type it.' : 'Drag to score, or save without one.'}
                    </p>
                  </>
                }
              />
              {prediction && !prediction.alreadyRated && (
                <PredictedScore
                  line
                  prediction={prediction}
                  locked={!pro}
                  onUpgrade={onUpgrade ? () => onUpgrade('predicted_score') : undefined}
                />
              )}
              <FriendRatingsLine ratings={friendRatings} />
              {ratingEnjoyment > 0 && ratingValue > 0 && (
                <p className="rank-preview">
                  Overall <ScoreReadout value={previewRank} />
                <span className="rank-preview-detail">
                  {' '}
                  From your rating, value score, and ranking preference.
                </span>
                </p>
              )}
              {nightOf && ratingEnjoyment > 0 && (
                <SameNightCompare
                  companions={nightCompanions}
                  weekCompanions={weekCompanions}
                  place={purchasedAt}
                  night={nightOf}
                  today={tonight}
                  picks={nightPicks}
                  note={nightNote}
                  quiet={openedScored}
                  onPick={(companion, pick) => chooseNightCompanion(companion.id, pick)}
                />
              )}
            </div>
          )}
          {wishlistForm && prediction && !prediction.alreadyRated && (
            <PredictedScore
              compact
              prediction={prediction}
              locked={!pro}
              onUpgrade={onUpgrade ? () => onUpgrade('predicted_score') : undefined}
            />
          )}
          {wishlistForm && <FriendRatingsLine ratings={friendRatings} />}

          {showNote && (
            <div ref={openAt === 'note' ? openAtRef : undefined}>
              <label className="field note-field">
                <span>{wishlistForm ? 'Notes' : 'Tasting notes'}</span>
                <textarea
                  ref={noteRef}
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    wishlistForm
                      ? 'Why do you want to try it? Where did you hear about it?'
                      : 'Anything else about this pour — story, food pairing, occasion…'
                  }
                />
              </label>
            </div>
          )}
          {showPhotos && (
            <div ref={openAt === 'photos' ? openAtRef : undefined}>
              <WinePhotoField photos={photos} onChange={setPhotos} onDraft={noteDraft('photo')} />
            </div>
          )}
          {(!showNote || (!wishlistForm && !showPhotos)) && (
            <div className="form-adds">
              {!showNote && (
                <button type="button" className="btn ghost" onClick={openNote}>
                  <IconPen size={18} /> Write a note
                </button>
              )}
              {!wishlistForm && !showPhotos && (
                <button type="button" className="btn ghost" onClick={() => setPhotosOpen(true)}>
                  <IconCamera size={18} /> Add a photo
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            className="form-details-toggle"
            aria-expanded={detailsOpen}
            // Nothing above it opens with it: this line would move from under the finger.
            onClick={() => setDetailsOpen(!detailsOpen)}
          >
            <span className="form-details-toggle-title">{detailsOpen ? 'Fewer details' : 'More details'}</span>{' '}
            {!detailsOpen && <span className="form-details-toggle-sub">{detailsSummary}</span>}
            <IconChevron className="ui-icon form-details-chevron" size={16} />
          </button>

          {detailsOpened && (
            // Once opened it stays, hidden, so what was typed in it is still checked at save.
            <div className="form-details" hidden={!detailsOpen} onInvalidCapture={() => setDetailsOpen(true)}>
              {detailFields.length > 0 && <div className="label-fields">{labelFields(detailFields)}</div>}
              <div className="form-rows">
                <FormRow
                  title="Where you drank it"
                  titleId="drink-place-label"
                  value={purchasedAt.trim() || 'Add a place'}
                  filled={Boolean(purchasedAt.trim())}
                >
                  <PlacePicker
                    value={purchasedAt}
                    onChange={setPurchasedAt}
                    labelledBy="drink-place-label"
                    recentPlaces={recentDrinkPlaces}
                    onDraft={noteDraft('place')}
                  />
                </FormRow>
                <FormRow
                  title={wishlistForm ? 'Price' : 'Price and value'}
                  value={priceSummary || 'Add a price'}
                  filled={Boolean(priceSummary)}
                >
                  <div className="label-fields">
                    <label className="field">
                      <span>Glass price ($)</span>
                      <input
                        type="number"
                        name="price"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={glassPrice}
                        onChange={(e) => setGlassPrice(e.target.value)}
                        placeholder="Optional"
                        enterKeyHint="next"
                        aria-label="Glass price in dollars"
                      />
                    </label>
                    <label className="field">
                      <span>Bottle price ($)</span>
                      <input
                        type="number"
                        name="price"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={bottlePrice}
                        onChange={(e) => setBottlePrice(e.target.value)}
                        placeholder="Optional"
                        enterKeyHint="next"
                        aria-label="Bottle price in dollars"
                      />
                    </label>
                  </div>
                  {!wishlistForm && (
                    <div className="value-score">
                      <p className="form-rating-hint">Worth the price? 1 to 10.</p>
                      <ScoreSlider value={ratingValue} onChange={setRatingValue} label="Value" />
                    </div>
                  )}
                </FormRow>
                {!wishlistForm && (
                  <>
                    <FormRow
                      title="Tried on"
                      value={nightOf ? (nightOf === tonight ? 'Today' : formatTriedOn(nightOf)) : 'Add a date'}
                      filled={Boolean(nightOf)}
                    >
                      <TriedOnField value={triedOn} onChange={setTriedOn} />
                    </FormRow>
                    <FormRow
                      title="Had it again"
                      value={pours.length > 0 ? `Tried ${1 + pours.length} times` : 'Not yet'}
                      filled={pours.length > 0}
                    >
                      <div className="repeat-pours">
                        <p className="form-rating-hint">
                          {pours.length === 0
                            ? 'The date above is the first time. Add a date each time you have it again.'
                            : `Tried ${1 + pours.length} times.`}
                        </p>
                        {pours.map((pour, index) => (
                          <div className="repeat-pour-row" key={`${pour.triedOn ?? 'open'}-${index}`}>
                            <input
                              type="date"
                              name="again-on"
                              aria-label={`Date for time ${index + 2}`}
                              value={pour.triedOn ?? ''}
                              max={isoDateFromLocal(new Date())}
                              onChange={(e) =>
                                setPours((current) =>
                                  current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { triedOn: normalizeTriedOn(e.target.value) }
                            : item,
                                  ),
                                )
                              }
                            />
                            <button
                              type="button"
                              className="btn ghost"
                    onClick={() =>
                      setPours((current) => current.filter((_, itemIndex) => itemIndex !== index))
                    }
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => setPours((current) => [...current, { triedOn: isoDateFromLocal(new Date()) }])}
                        >
                          Add a date
                        </button>
                      </div>
                    </FormRow>
                    {signedIn && cloudConfigured && (
                      <FormRow
                        title="Drank with"
                      value={withNames.join(', ') || (withFriendIds.length > 0 ? `${withFriendIds.length} tagged` : 'Tag friends')}
                        filled={withFriendIds.length > 0}
                      >
                        <WithFriendsPicker
                          friends={acceptedFriends}
                          selected={withFriendIds}
                          onChange={setWithFriendIds}
                          cantConnect={cantConnect}
                        />
                      </FormRow>
                    )}
                    <FormRow
                      title="Taste"
                      value={tasteTouched ? 'Your own' : type ? `Typical ${tasteBasedOn}` : 'Set your own'}
                      filled={tasteTouched}
                    >
                      <div className="taste-section">
                        <p className="taste-caption">
                          {tasteTouched ? (
                            <>
                              Customized to your palate.{' '}
                              <button type="button" className="link-btn" onClick={() => setTasteTouched(false)}>
                                Reset to typical
                              </button>
                            </>
                          ) : (
              type
                ? `Typical ${tasteBasedOn} profile — drag to match your pour.`
                : 'Pick a type to see its typical profile, or drag to set your own.'
                          )}
                        </p>
                        <TasteInput
                          taste={taste}
                          wineType={type}
                          onChange={(t) => {
                            setTaste(t)
                            setTasteTouched(true)
                          }}
                        />
                      </div>
                    </FormRow>
                    <FormRow
                      title="Tasting tags"
                      value={tastingTags.map(tastingTagLabel).join(', ') || 'Add tags'}
                      filled={tastingTags.length > 0}
                    >
                      <TastingTagsInput
                        selected={tastingTags}
                        onChange={setTastingTags}
                        pro={pro}
                        cellarWines={triedCellar}
                        onUpgrade={onUpgrade ? () => onUpgrade('tasting_tags') : undefined}
                        onDraft={noteDraft('tag')}
                      />
                    </FormRow>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="modal-actions">
          {error && error !== PICK_A_TYPE && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions-buttons">
            {scoreBelow && ratingEnjoyment === 0 && (
              <button type="button" className="btn ghost wine-form-score" disabled={saving} onClick={showScore}>
                Score it
              </button>
            )}
            <button type="submit" className="btn primary wine-form-submit" disabled={saving}>
              {saving ? 'Saving…' : submitLabel}
            </button>
          </div>
        </div>
      </form>
      {duplicate && (
        <DuplicateWineDialog
          existing={duplicate}
          onDismiss={() => setDuplicate(null)}
          onView={() => {
            const match = duplicate
            setDuplicate(null)
            if (onViewExisting) onViewExisting(match)
            else onClose()
          }}
          onLogAnyway={() => {
            allowDuplicateRef.current = true
            setDuplicate(null)
            const pending = pendingWineRef.current
            if (pending) void send(pending)
          }}
          onHadAgain={recordAgain}
        />
      )}
    </div>
  )
}

function UnsureTag() {
  return <span className="unsure-tag">Check</span>
}
