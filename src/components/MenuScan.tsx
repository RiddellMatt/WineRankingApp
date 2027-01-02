import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { PredictedScore } from './PredictedScore'
import { track } from '../lib/analytics'
import {
  hasType,
  isWishlistDuplicate,
  menuMatchTaste,
  menuMatchToTriedDraft,
  menuMatchToWishlist,
} from '../lib/wishlist'
import { TasteDisplay } from './TasteProfile'
import { tasteSummaryLine, toggleKey } from '../lib/tasteSummary'
import { SAVED_LABEL, likelyBasis, matchNote, menuName, priceLines, reasonsOnce, rowReason, strongestFirst, tieNote } from '../lib/menuCardText'
import { compositeScore } from '../lib/ranking'
import { scoreTextStyle } from '../lib/scoreScale'
import {
  isUnranked,
  menuCard,
  readMenuText,
  unrankedNotice,
  type MenuMatch,
  type ParsedMenuWine,
} from '../menuMatch'
import {
  cardKeys,
  cardsNow,
  caughtUp,
  menuPrediction,
  updateOffered,
  withPhoto,
  type MenuResults,
  type ScoreBasis,
} from '../lib/menuResults'
import { menuScanSession } from '../lib/menuScanSession'
import type { CellarSource } from '../lib/useAccountCellar'
import { ShopForWine } from './ShopForWine'
import { MenuScanError, scanMenuWithAi, type MenuScanMode } from '../lib/menuScanApi'
import {
  aiScanOffFailure,
  appFailure,
  deviceFailure,
  failureOnPlan,
  freeScansAfter,
  freeScansAfterBasicFallback,
  limitFailure,
  noWinesFailure,
  offlineFailure,
  requestUsedNoScan,
  scanRequestFailure,
  shelfNeedsProFailure,
  shelfUnavailableFailure,
} from '../lib/scanFailure'
import { SHELF_NEEDS_PRO_LINE } from '../lib/viewfinderCopy'
import { reportScanError } from '../lib/scanErrorReport'
import { aiScanConsent, useAiScanConsent } from '../lib/aiScanConsent'
import { AI_SCAN_CONSENT_COPY } from '../lib/aiScanConsentCopy'
import { chooseAiScan } from '../lib/aiScanConsentSync'
import { showToast } from '../lib/feedback'
import { AiScanConsentSheet, AiScanOffLine, type AiScanAnswer } from './AiScanConsentSheet'
import { MenuUpdateOffer } from './MenuUpdateOffer'
import { ScanFailedCard } from './ScanFailedCard'
import { menuMatchShareInput } from '../lib/menuShare'
import { freeScansLeft, setFreeScansLeft, useFreeScansLeft } from '../lib/freeScans'
import { giveBackScan, recountScans, scanReturnsWaiting, settleScanReturns, useScanReturnPending } from '../lib/scanReturns'
import { menuScanDetailsLocked } from '../lib/menuPaywall'
import { SCREENSHOT_MENU_EVENT } from '../lib/screenshotMode'
import { MENU_SCAN_CONFIG } from '../config'
import type { RankingPreference, Wine, WineDraft } from '../types'
import type { ProLink } from '../lib/proLink'
import type { TastePrior } from '../lib/tasteQuiz'
import { findFriendRatings, type FriendWine } from '../lib/friendRatings'
import { FriendRatingsLine } from './FriendRatingsLine'
import type { ShareWineCardInput } from '../lib/shareWineCard'
import { ScanPourOverlay } from './ScanPourOverlay'
import { ShareWineCardSheet } from './ShareWineCardSheet'
import type { PhotoSource } from './Viewfinder'
import { IconBookmark, IconCamera, IconChevron } from './icons/UiIcons'

/** What the Add tab's frame needs from menu and shelf scans. */
export interface FinderControls {
  pick: (mode: MenuScanMode, from: PhotoSource) => void
  /** How far the on-device reader is, in words. The AI scan has a screen of its own. */
  reading: string | null
  scanning: boolean
  /** Results, or what went wrong, are on the page. */
  settled: boolean
}

interface Props {
  /** The frame above the results, which starts the scans. */
  finder?: (controls: FinderControls) => ReactNode
  /** The frame's own button goes to Pro, so the line under it doesn't offer it too. */
  goProShown?: boolean
  /** The frame is on Shelf and locked: the page says why, once, and doesn't offer Pro a second way (#1070). */
  shelfLocked?: boolean
  /** No free AI scan is left to read a shelf with: every way to a new shelf photo opens the Pro sheet instead (#1070). */
  shelfNeedsPro?: boolean
  wines: Wine[]
  /** Where `wines` came from: results offer an update when the cellar loads after them. */
  cellarSource: CellarSource
  wishlist: Wine[]
  rankingPreference: RankingPreference
  pro: boolean
  signedIn: boolean
  /** Whose answer about AI scan photos counts (#616). */
  userId?: string
  cloudConfigured: boolean
  /** Open the paywall; shelf scans say so. */
  onUpgrade: (source?: 'menu_scan' | 'shelf_scan') => void
  /** The server refused an AI scan for want of Pro while the screen says Pro (#603). `sentAt`: when it was sent, on the clock of `performance.now()`. */
  onProRefused?: (sentAt: number) => void
  /** Asks the store and the server again about a purchase the server missed. */
  onLinkPro?: () => Promise<ProLink>
  /** Scan one bottle's label, for a bottle the shelf photo missed. */
  onScanBottle?: () => void
  onSaveWishlist: (wine: WineDraft) => void | Promise<void>
  onAddToCellar?: (wine: WineDraft) => void
  tastePrior?: TastePrior | null
  /** Open the taste quiz over results that have nothing to rank by. */
  onTakeTasteQuiz?: () => void
  /** Rated bottles from friends' cellars, for "your friends rated this". */
  friendWines?: readonly FriendWine[]
}

/** The consent sheet is open: for this photo, or for none when it came from "Turn on". */
interface Asking {
  userId?: string
  mode: MenuScanMode
  file?: File
  /** The photo adds to the shelf results on screen. */
  append?: boolean
}

/** The phone's view of the connection, read when a scan fails. */
function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function scoreClass(score: number): string {
  if (score >= 85) return 'great'
  if (score >= 70) return 'good'
  return ''
}

export function MenuScan({
  finder,
  goProShown = false,
  shelfLocked = false,
  shelfNeedsPro = false,
  wines,
  cellarSource,
  wishlist,
  rankingPreference,
  pro,
  signedIn,
  userId,
  cloudConfigured,
  onUpgrade,
  onProRefused,
  onLinkPro,
  onScanBottle,
  onSaveWishlist,
  onAddToCellar,
  tastePrior = null,
  onTakeTasteQuiz,
  friendWines = [],
}: Props) {
  // Kept outside this screen, which goes away with its tab (#695).
  const session = menuScanSession(userId ?? null)
  const { state, source, openTaste, savedAs, addedAs, previewUrl } = useSyncExternalStore(session.subscribe, session.view, session.view)
  const { setState, setOpenTaste, basisRef, proRef } = session
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const shelfInputRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const shelfCameraRef = useRef<HTMLInputElement>(null)
  // The shelf being added to: more photos of it join the same results.
  const appendShelfRef = useRef(false)
  /** Null until it is known: no number is shown, and the server decides a scan. */
  const freeRemaining = useFreeScansLeft(userId)
  const returnPending = useScanReturnPending(userId)
  const [shareInput, setShareInput] = useState<ShareWineCardInput | null>(null)
  const aiAvailable = signedIn && cloudConfigured && (pro || freeRemaining !== 0)
  // They could use AI scans but turned them down: no photo leaves the phone (#616).
  const aiOff = useAiScanConsent(userId) === 'off' && aiAvailable
  const [asking, setAsking] = useState<Asking | null>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const failedRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // What a screen reader is told once the list has been updated.
  const [updatedSaid, setUpdatedSaid] = useState('')
  // A scan takes seconds, and the cellar can load meanwhile: score by what is here when it ends.
  basisRef.current = { wines, rankingPreference, tastePrior, cellar: cellarSource }

  // The plan can also change while a scan runs; a refusal is read by the plan on screen when it lands.
  proRef.current = pro

  useEffect(() => session.showScreen(), [session])

  // New results open at their header, not wherever the page was scrolled. Ones already seen stay where they were.
  const resultsKey = state.phase === 'results' ? state.matches.length : -1
  useEffect(() => {
    if (resultsKey < 0 || session.broughtTo === resultsKey) return
    session.broughtTo = resultsKey
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    resultsRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }, [resultsKey, session])

  // A failed scan's card can sit below the fold on a small phone, under the tab
  // bar and the offline banner. Bring it to the middle of the screen so the
  // person sees what went wrong and the next step.
  const failure = state.phase === 'failed' ? state.failure : null
  // What the card offers changes with the plan and the free count, and so do its words about them.
  const failedCard = failure && failureOnPlan(failure, pro, freeRemaining, returnPending)
  const offersPro = failedCard?.offerPro === true
  useEffect(() => {
    if (!failure || session.broughtTo === failure) return
    session.broughtTo = failure
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    failedRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }, [failure, session])

  // The ad banner's room can arrive, or grow, after the card was centred, leaving
  // "Go Pro" and its neighbour under the ad: centre it again in what is left.
  useEffect(() => {
    if (!failure || !offersPro) return
    const root = document.documentElement
    const room = () => root.style.getPropertyValue('--banner-content-pad')
    let seen = room()
    const watch = new MutationObserver(() => {
      if (room() === seen) return
      seen = room()
      failedRef.current?.scrollIntoView({ block: 'center' })
    })
    watch.observe(root, { attributes: true, attributeFilter: ['style'] })
    return () => watch.disconnect()
  }, [failure, offersPro])

  // A cellar that loaded after the results never moves them: an offer floats
  // over the page. No new photo, no request, no free scan.
  const basis: ScoreBasis = { wines, rankingPreference, tastePrior, cellar: cellarSource }
  const locks = {
    pro,
    detailsLocked: state.phase === 'results' && menuScanDetailsLocked(pro, state.remaining),
  }
  const update = state.phase === 'results' ? updateOffered(state, basis, locks) : null
  const offered = update !== null
  // Until the button is used, the cards are drawn from the cellar that scored them.
  const scoredBy = update && state.phase === 'results' ? state.wines : wines

  // The quiz was taken over unranked results, or a first wine rated: rank them
  // now. Cards keep their keys, so nothing on them resets.
  useEffect(() => {
    if (state.phase !== 'results') return
    const next = caughtUp(
      state,
      { wines, rankingPreference, tastePrior, cellar: cellarSource },
      { pro, detailsLocked: menuScanDetailsLocked(pro, state.remaining) },
    )
    if (next) setState({ ...state, ...next })
  }, [state, tastePrior, wines, rankingPreference, cellarSource, pro, setState])

  /** The button on the offer: the list a scan made now would give. */
  function applyUpdate() {
    if (state.phase !== 'results' || !update) return
    const first = update.matches[0]
    flushSync(() => {
      setState({ ...state, ...update })
      setUpdatedSaid(`List updated. ${first.line} is now first.`)
    })
    // The button is gone: carry on from the top of the new list.
    titleRef.current?.focus({ preventScroll: true })
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    resultsRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }

  // Screenshot builds only: shows a sample menu as if it had just been scanned.
  useEffect(() => {
    if (import.meta.env.VITE_SCREENSHOT_MODE !== '1') return
    const onMenu = (event: Event) =>
      setState({ phase: 'results', ...withPhoto(null, (event as CustomEvent<ParsedMenuWine[]>).detail, basisRef.current), source: 'menu' })
    window.addEventListener(SCREENSHOT_MENU_EVENT, onMenu)
    return () => window.removeEventListener(SCREENSHOT_MENU_EVENT, onMenu)
  }, [setState, basisRef])

  function cancelScan() {
    session.abort?.abort()
    session.abort = null
    setState(session.beforeScan)
  }

  async function runBasicScan(file: File, basicFallback = false) {
    setState({ phase: 'scanning', pct: 0, mode: 'basic' })
    const { ocrImage } = await import('../scanner')
    const text = await ocrImage(file, (pct) => setState({ phase: 'scanning', pct, mode: 'basic' }))
    const results = withPhoto(null, readMenuText(text), basisRef.current)
    if (results.matches.length === 0) {
      setState({ phase: 'failed', failure: noWinesFailure('menu', false), mode: 'menu', viaAi: false })
    } else {
      setOpenTaste(new Set())
      // Started from a card about Pro (none left, or a missed purchase): the connection is fine, so the note doesn't blame it.
      const proRequired = failure?.reason === 'pro_required' || offersPro
      setState({ phase: 'results', ...results, source: 'menu', basicFallback, proRequired })
    }
  }

  /** "Use basic scan" on an offline or network failure, or a scan refused for want of Pro: the person chose it (#334). */
  async function runBasicFallback(file: File) {
    track({ name: 'scan_fallback_basic', props: { kind: 'menu' } })
    try {
      await runBasicScan(file, true)
      const freeLeft = freeScansAfterBasicFallback(freeRemaining ?? 0, pro)
      if (freeLeft != null) setFreeScansLeft(userId, freeLeft)
    } catch (err) {
      console.warn('Menu scan failed on this device', err)
      setState({ phase: 'failed', failure: deviceFailure(), mode: 'menu', viaAi: false })
    }
  }

  /** `link`: the server refused this photo for want of Pro, so the purchase is linked first (#603). */
  async function runAiScan(file: File, mode: MenuScanMode, append: MenuResults | null = null, link = false) {
    const preview = URL.createObjectURL(file)
    session.setPreviewUrl(preview)
    const controller = new AbortController()
    session.abort = controller
    session.beforeScan = state.phase === 'results' ? state : { phase: 'idle' }
    setState({ phase: 'scanning', pct: 15, mode: 'ai', linking: link })
    let sentAt = 0
    /** The server has read the photo, so what fails from here on is the app. */
    let answered = false
    const scanId = crypto.randomUUID()
    const freeBefore = freeScansLeft(userId)
    /** This scan wasn't shown: asks for it back, and is true when it is certain not to count (#957). Pro doesn't use the free scans. */
    const giveBack = async (reason: string) =>
      !pro && userId !== undefined && (await giveBackScan(userId, { id: scanId, kind: mode, reason }, freeBefore))
    try {
      if (link) {
        const linked = await onLinkPro?.()
        if (controller.signal.aborted) return
        // No live subscription after all: the free plan's card. The server has already said no free scan is left.
        if (linked === 'free') {
          setFreeScansLeft(userId, 0)
          setState({ phase: 'failed', failure: scanRequestFailure(mode, { message: '', code: 'pro_required' }, true, false), mode, retry: file, viaAi: true })
          return
        }
        // Not linked: the server may still have caught up, so the scan asks it.
        if (linked === 'linked') link = false
        setState({ phase: 'scanning', pct: 15, mode: 'ai' })
      }
      sentAt = performance.now()
      const { wines: parsed, remaining } = await scanMenuWithAi(file, mode, controller.signal, scanId)
      if (controller.signal.aborted) return
      answered = true
      // Before anything can fail: the server has counted this scan.
      const freeLeft = freeScansAfter({ kind: 'answered', remaining }, pro)
      if (freeLeft != null) setFreeScansLeft(userId, freeLeft)
      setState({ phase: 'scanning', pct: 85, mode: 'ai' })
      const results = withPhoto(append, parsed, basisRef.current)
      if (mode === 'shelf') {
        track({
          name: 'shelf_scan_completed',
          props: {
            pro,
            wines_found: parsed.length,
            more_photos: append !== null,
            free_remaining: pro ? null : (remaining ?? null),
          },
        })
      } else {
        track({
          name: 'menu_scan_completed',
          props: { pro, wines_found: results.matches.length, free_remaining: pro ? null : (remaining ?? null) },
        })
      }
      if (results.matches.length === 0) {
        // The server releases a scan that found no wines, so it isn't used up.
        setState({ phase: 'failed', failure: noWinesFailure(mode, true), mode, viaAi: true })
      } else {
        setOpenTaste(new Set())
        setState({ phase: 'results', ...results, remaining, pro, source: mode })
      }
    } catch (err) {
      // Cancelled: the state is already back where it was.
      if (controller.signal.aborted) return
      const scanError = err instanceof MenuScanError ? err : null
      const unreadable = scanError?.unreadable
      if (answered || unreadable) {
        console.warn('Could not show the scanned wines', err)
        reportScanError(err, unreadable ? "The scan's answer had no list of wines" : "The scan's answer could not be shown")
        if (unreadable?.remaining !== undefined && !pro) setFreeScansLeft(userId, unreadable.remaining)
        const { reason } = appFailure(mode)
        track({ name: mode === 'shelf' ? 'shelf_scan_failed' : 'menu_scan_failed', props: { reason } })
        const kept = await giveBack(reason)
        if (controller.signal.aborted) return
        setState({ phase: 'failed', failure: appFailure(mode, kept), mode, retry: file, viaAi: true })
        return
      }
      const online = isOnline()
      if (scanError?.code === 'not_configured' && online) {
        track({ name: mode === 'shelf' ? 'shelf_scan_failed' : 'menu_scan_failed', props: { reason: 'not_configured' } })
        if (mode === 'shelf') {
          setState({ phase: 'failed', failure: shelfUnavailableFailure(), mode, viaAi: true })
          return
        }
        await runBasicScan(file)
        return
      }
      if (!scanError) console.warn('Menu scan failed', err)
      const proNow = proRef.current
      const failure = scanRequestFailure(
        mode,
        scanError,
        online,
        proNow,
      )
      track({
        name: mode === 'shelf' ? 'shelf_scan_failed' : 'menu_scan_failed',
        props: { reason: failure.reason },
      })
      // Before the card is chosen, so it doesn't say none are left when the server has released this one.
      if (!pro && userId && scanError && !scanError.lost && requestUsedNoScan(scanError)) {
        await recountScans(userId)
        if (controller.signal.aborted) return
      }
      if (scanError?.lost) {
        failure.scanKept = await giveBack(failure.reason)
        if (controller.signal.aborted) return
      }
      const freeLeft = freeScansAfter({ kind: 'failed', code: scanError?.code }, proNow)
      if (freeLeft != null) setFreeScansLeft(userId, freeLeft)
      if (failure.reason === 'pro_required' && proNow) onProRefused?.(sentAt)
      // On another tab the card says it when they come back: no sheet over what they are doing.
      if (scanError?.code === 'pro_required' && !proNow && session.onScreen()) onUpgrade(mode === 'shelf' ? 'shelf_scan' : 'menu_scan')
      setState({
        phase: 'failed',
        failure,
        mode,
        retry: failure.retrySame || failure.offerPro ? file : undefined,
        // Refused on the free plan, there is no purchase to link: if they go Pro from the card, Try again just scans.
        link: !failure.offerPro && (link || failure.reason === 'pro_required'),
        viaAi: true,
      })
    } finally {
      if (session.abort === controller) session.abort = null
      URL.revokeObjectURL(preview)
      session.setPreviewUrl(null)
    }
  }

  /** Scans that wait to be given back go first, so this one starts from the real count (#957). False when cancelled meanwhile. */
  async function settleReturns(account: string): Promise<boolean> {
    const controller = new AbortController()
    session.abort = controller
    session.beforeScan = state.phase === 'results' ? state : { phase: 'idle' }
    setState({ phase: 'scanning', pct: 5, mode: 'ai' })
    await settleScanReturns(account)
    if (session.abort === controller) session.abort = null
    return !controller.signal.aborted
  }

  /** `retry`: from "Try again", which never becomes a basic scan by itself (#1008). */
  async function handleFile(file: File, mode: MenuScanMode, link = false, retry = false) {
    // Trying a photo again doesn't go through `pickPhoto`, and the wait names what is being read.
    session.setSource(mode)
    const append =
      mode === 'shelf' && appendShelfRef.current && state.phase === 'results' && state.source === 'shelf'
        ? state
        : null
    appendShelfRef.current = false
    const consent = aiScanConsent(userId)
    if (!pro && userId && consent === 'allowed' && scanReturnsWaiting(userId) && !(await settleReturns(userId))) return
    // As it is now: a scan may just have been given back.
    const aiAvailable = signedIn && cloudConfigured && (pro || freeScansLeft(userId) !== 0)
    try {
      if (aiAvailable && consent === 'off' && mode === 'menu') {
        await runBasicScan(file)
      } else if (aiAvailable && !isOnline()) {
        // No connection: say so now. The photo never leaves the phone, so no scan is held.
        setState({ phase: 'failed', failure: offlineFailure(mode, true, false), mode, retry: file, link, viaAi: true })
        track({ name: mode === 'shelf' ? 'shelf_scan_failed' : 'menu_scan_failed', props: { reason: 'offline' } })
      } else if (aiAvailable && consent !== 'allowed') {
        // Nothing is sent before a yes. The photo waits here for the answer.
        setAsking({ userId, mode, file, append: append !== null })
      } else if (aiAvailable) {
        await runAiScan(file, mode, append, link)
      } else if (mode === 'shelf') {
        // Reading a whole shelf needs the AI scan; the on-device reader can't.
        setState({
          phase: 'failed',
          failure: signedIn
            ? shelfNeedsProFailure()
            : limitFailure('Sign in to scan a shelf', 'Shelf scans use AI, which needs an account.', 'auth_required'),
          mode,
          retry: signedIn ? file : undefined,
          viaAi: false,
        })
        if (signedIn) onUpgrade('shelf_scan')
      } else if (retry && signedIn && cloudConfigured) {
        // The last free scan went since the card was shown: it says so, and offers the basic scan by its name.
        setState({ phase: 'failed', failure: scanRequestFailure(mode, { message: '', code: 'pro_required' }, true), mode, retry: file, viaAi: true })
      } else {
        await runBasicScan(file)
      }
    } catch (err) {
      console.warn('Menu scan failed on this device', err)
      // The on-device reader ships with the app and never needs a connection,
      // so a failure here is about the photo, online or not.
      setState({ phase: 'failed', failure: deviceFailure(), mode, viaAi: false })
    }
  }

  function answerAiScan(answer: AiScanAnswer | null) {
    setAsking(null)
    // Closed without an answer, or someone else is signed in now: as if it was never asked.
    if (!asking || !answer || !userId || asking.userId !== userId) return
    const { file, mode, append = false } = asking
    chooseAiScan(userId, answer === 'allow', { from: 'sheet', kind: mode })
    if (!file) {
      if (answer === 'allow') showToast(AI_SCAN_CONSENT_COPY.turnedOn)
    } else if (answer === 'decline' && mode === 'shelf') {
      setState({ phase: 'failed', failure: aiScanOffFailure(), mode, retry: file, viaAi: false })
    } else {
      appendShelfRef.current = append
      void handleFile(file, mode)
    }
  }

  const aiScanning = state.phase === 'scanning' && state.mode === 'ai'

  const reading = state.phase === 'scanning' && state.mode === 'basic' ? `Reading menu… ${state.pct}%` : null

  function pickPhoto(mode: MenuScanMode, append = false, from: PhotoSource = 'photos') {
    // Before the camera, not after the photo. What is on the page stays.
    if (mode === 'shelf' && shelfNeedsPro) {
      onUpgrade('shelf_scan')
      return
    }
    session.setSource(mode)
    setUpdatedSaid('')
    appendShelfRef.current = append
    const [photos, camera] = mode === 'shelf' ? [shelfInputRef, shelfCameraRef] : [inputRef, cameraRef]
    ;(from === 'camera' ? camera : photos).current?.click()
  }

  function handlePicked(event: ChangeEvent<HTMLInputElement>, mode: MenuScanMode) {
    const file = event.target.files?.[0]
    if (file) void handleFile(file, mode)
    else appendShelfRef.current = false
    event.target.value = ''
  }

  const unranked = state.phase === 'results' && isUnranked(state.matches)
  const notice =
    state.phase === 'results' ? unrankedNotice(state.matches, scoredBy, rankingPreference, tastePrior) : null
  // Free scans are counted for every kind of scan, so that count is the live one. Pro's is known only from a scan made on Pro.
  const scansLeft = pro ? (state.phase === 'results' && state.pro ? state.remaining : null) : freeRemaining
  const showQuota = aiAvailable && !aiOff && state.phase === 'results' && state.remaining != null && scansLeft != null
  const showFreeNote = aiAvailable && !aiOff && !pro && !showQuota && freeRemaining !== null
  // One way to Pro at a time: the card's button stands in for the line.
  const showUpgrade = !aiAvailable && !pro && signedIn && freeRemaining === 0 && !offersPro && !shelfLocked
  // With results or a failed scan below, the frame has no words. A card that offers Pro has its own.
  const showShelfLocked = shelfLocked && (state.phase === 'results' || state.phase === 'failed') && !offersPro
  const showSignIn = !signedIn && cloudConfigured
  const showOcrNote = !aiAvailable && pro && signedIn
  // Under a menu read on this phone; the shelf's own card says it.
  const showAiOff =
    aiOff &&
    ((state.phase === 'results' && state.source === 'menu' && state.remaining == null) ||
      (state.phase === 'failed' && state.mode === 'menu' && !state.viaAi))
  const showStatus =
    showFreeNote ||
    showUpgrade ||
    showShelfLocked ||
    showSignIn ||
    showQuota ||
    showOcrNote ||
    state.phase === 'failed' ||
    (state.phase === 'results' && state.basicFallback === true)

  const keys = state.phase === 'results' ? cardKeys(state) : []
  const matches = state.phase === 'results' ? state.matches : null
  const cards = useMemo(
    () => (matches ? cardsNow(matches, scoredBy, rankingPreference, tastePrior) : []),
    [matches, scoredBy, rankingPreference, tastePrior],
  )
  const shown = cards.map(({ match }) => match)
  const rated = useMemo(
    () => scoredBy.filter((wine) => compositeScore(wine, rankingPreference) > 0),
    [scoredBy, rankingPreference],
  )
  const explained =
    state.phase !== 'results' || unranked || locks.detailsLocked
      ? null
      : // By the wines that ranked them: one rated since has moved no match here.
        [matchNote(state.wines.filter((wine) => compositeScore(wine, rankingPreference) > 0).length, state.quiz), tieNote(shown)]
          .filter(Boolean)
          .join(' ')

  // Opened wines are kept with the open sliders, so they too survive a visit to another tab.
  // A lone wine starts open, with nothing to compare it with: its key says closed instead.
  const wineKey = (key: string) => `wine|${key}`
  const isOpen = (key: string) => openTaste.has(wineKey(key)) !== (shown.length === 1)

  // Only what is known: a purchase being linked, the photo not sent yet, or a scan on its way.
  const reads = state.phase === 'scanning' && !state.linking && previewUrl !== null
  const waitMessage =
    state.phase === 'scanning' && state.linking ? 'Linking…' : reads ? `Reading the ${source}…` : 'Getting ready…'

  function toggleTaste(key: string) {
    setOpenTaste((prev) => toggleKey(prev, key))
  }

  /** One of these wines was made from this card. Whichever button made it, it may have moved from the wishlist to the cellar since. */
  const madeFrom = (key: string, list: Wine[]) => list.some(({ id }) => id === savedAs.get(key) || id === addedAs.get(key))

  function isSaved(match: MenuMatch, key: string): boolean {
    return madeFrom(key, wishlist) || isWishlistDuplicate(wishlist, menuMatchToWishlist(match))
  }

  async function handleSaveToWishlist(match: MenuMatch, key: string) {
    if (!pro) {
      onUpgrade()
      return
    }
    if (isSaved(match, key)) return
    const draft = menuMatchToWishlist(match)
    if (!hasType(draft)) {
      // Nothing is saved yet: this opens the save form, which asks for the type.
      session.startAdding(key, draft)
      await onSaveWishlist(draft)
      return
    }
    setSavingKey(key)
    try {
      await onSaveWishlist(draft)
      session.noteSaved(key, draft.id)
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <div className="menu-scan">
      <ScanPourOverlay
        open={aiScanning}
        variant="menu"
        message={waitMessage}
        longMessage={reads ? 'Still reading…' : undefined}
        previewUrl={previewUrl}
        onCancel={cancelScan}
      />
      {asking && <AiScanConsentSheet kind={asking.mode} onAnswer={answerAiScan} />}
      <section className="menu-scan-start" aria-label="Scan">
        {finder?.({
          pick: (mode, from) => pickPhoto(mode, false, from),
          reading,
          scanning: state.phase === 'scanning',
          settled: state.phase === 'results' || state.phase === 'failed',
        })}
        {/* "Photos" and, as before, every other way to a new photo; then the frame's button, which goes straight to the camera. */}
        <input ref={inputRef} type="file" accept="image/*" hidden data-scan="menu-photos" onChange={(e) => handlePicked(e, 'menu')} />
        <input ref={shelfInputRef} type="file" accept="image/*" hidden data-scan="shelf-photos" onChange={(e) => handlePicked(e, 'shelf')} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden data-scan="menu-camera" onChange={(e) => handlePicked(e, 'menu')} />
        <input ref={shelfCameraRef} type="file" accept="image/*" capture="environment" hidden data-scan="shelf-camera" onChange={(e) => handlePicked(e, 'shelf')} />
        {showStatus && (
          <div className="menu-scan-status">
            {showFreeNote && (
              <p className="menu-scan-note">
                <strong>
                  {freeRemaining} free AI scan{freeRemaining === 1 ? '' : 's'} left.
                </strong>{' '}
                {goProShown ? null : signedIn ? (
                  <button type="button" className="link-btn" onClick={() => onUpgrade()}>
                    Pro includes {MENU_SCAN_CONFIG.monthlyLimit} a month.
                  </button>
                ) : (
                  <>Pro includes {MENU_SCAN_CONFIG.monthlyLimit} a month.</>
                )}
              </p>
            )}
            {showShelfLocked && <p className="menu-scan-note">{SHELF_NEEDS_PRO_LINE}</p>}
            {showUpgrade && (
              <p className="menu-scan-note">
                <button type="button" className="link-btn" onClick={() => onUpgrade()}>
                  Upgrade
                </button>{' '}
                for more AI menu and shelf scans.
              </p>
            )}
            {showSignIn && <p className="menu-scan-note">Sign in to use AI menu scan.</p>}
            {showQuota && (
              <p className="menu-scan-quota">
                {/* Free scans are a lifetime allowance; Pro's reset each month. */}
                {scansLeft} {pro ? 'AI' : 'free AI'} scan{scansLeft === 1 ? '' : 's'} left
                {pro ? ' this month' : ''}
              </p>
            )}
            {showAiOff && state.phase === 'failed' && (
              <AiScanOffLine className="menu-scan-note" onTurnOn={() => setAsking({ userId, mode: 'menu' })} />
            )}
            {!showAiOff && state.phase === 'results' && state.basicFallback && (
              <p className="menu-scan-note">
                Basic scan, read on this phone.{!state.proRequired && ' Scan again with AI once you’re connected.'}
              </p>
            )}
            {showOcrNote && (
              <p className="menu-scan-note">Reading the menu on this phone. AI menu scan isn’t available right now.</p>
            )}
            {state.phase === 'failed' && failedCard && (
              <ScanFailedCard
                ref={failedRef}
                failure={failedCard}
                showScanKept={!pro && state.viaAi}
                onAnotherPhoto={() => pickPhoto(state.mode)}
                onRetrySame={
                  state.retry
                    ? () => {
                        const file = state.retry!
                        void handleFile(file, state.mode, state.link, true)
                      }
                    : undefined
                }
                onBasicScan={
                  state.retry
                    ? () => {
                        const file = state.retry!
                        void runBasicFallback(file)
                      }
                    : undefined
                }
                onGoPro={() => onUpgrade(state.mode === 'shelf' ? 'shelf_scan' : 'menu_scan')}
                onTurnOnAi={
                  state.retry
                    ? () => {
                        const file = state.retry!
                        void handleFile(file, state.mode)
                      }
                    : undefined
                }
              />
            )}
          </div>
        )}
      </section>

      {state.phase === 'results' && (
        <div className="menu-results-header" ref={resultsRef}>
          <h2 className="menu-results-title" ref={titleRef} tabIndex={-1}>
            {state.matches.length} {state.matches.length === 1 ? 'wine' : 'wines'}{' '}
            {state.source === 'shelf' ? 'on this shelf' : 'on this menu'}
          </h2>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => pickPhoto(state.source)}
          >
            <IconCamera size={16} /> Scan again
          </button>
        </div>
      )}

      {/* Under the header the page scrolls to, so it is seen with the results (#616). */}
      {showAiOff && state.phase === 'results' && (
        <AiScanOffLine className="menu-results-note" onTurnOn={() => setAsking({ userId, mode: 'menu' })} />
      )}

      {notice === 'quiz' && onTakeTasteQuiz && (
        <div className="menu-quiz-offer">
          <p className="menu-quiz-offer-text">Answer a few questions to see your matches</p>
          <p className="menu-quiz-offer-detail">Until then, this is the list in the order it was read.</p>
          <button type="button" className="btn ghost menu-quiz-offer-start" onClick={onTakeTasteQuiz}>
            Take the quiz
          </button>
        </div>
      )}

      {notice === 'no-match' && (
        <p className="menu-results-note">We couldn’t rank these wines for you yet.</p>
      )}

      {locks.detailsLocked && state.phase === 'results' && (
        <p className="menu-results-note">
          {!unranked && 'Rankings are in. '}
          <button
            type="button"
            className="link-btn"
            onClick={() => onUpgrade(state.source === 'shelf' ? 'shelf_scan' : 'menu_scan')}
          >
            Upgrade
          </button>{' '}
          for the reasons and to save a bottle.
        </p>
      )}

      {explained && <p className="menu-results-note">{explained}</p>}

      {/* In the page from the start, so that what is put in it is read out. */}
      <p className="visually-hidden" role="status">
        {state.phase !== 'results' ? '' : offered ? 'Your cellar has loaded. The ranking may change. You can update the list.' : updatedSaid}
      </p>

      {state.phase === 'results' && <MenuUpdateOffer open={offered} onUpdate={applyUpdate} />}

      {state.phase === 'results' && (
        // A new list once it is ranked. The best pick is a card, the others are rows; a tap opens a wine in place.
        <ol className={`menu-results${unranked ? '' : ' is-ranked'}`} key={unranked ? 'unranked' : 'ranked'}>
          {cards.map(({ match: m, button }, i) => {
            const { detailsLocked } = locks
            const key = keys[i]
            const card = menuCard(shown, i)
            const showsMatch = !unranked && !card.unknown
            const saved = isSaved(m, key)
            const saving = savingKey === key
            const taste = menuMatchTaste(m)
            const tasteWords = tasteSummaryLine(taste?.taste).split(' · ')
            const lastTaste = tasteWords.pop()
            const tasteOpen = openTaste.has(key)
            const tastePanelId = `menu-taste-${i}`
            const detailId = `menu-detail-${i}`
            const open = !detailsLocked && isOpen(key)
            const cellarDraft = menuMatchToTriedDraft(m)
            // In the cellar from this card: nothing more to add.
            const added = madeFrom(key, wines)
            const cellarBtn = added ? { label: 'In your cellar', inCellar: true } : button
            const reasons = detailsLocked
              ? []
              : reasonsOnce(
                  strongestFirst(card.reasons, m.standInReason).map((r) => rowReason(r, rated, rankingPreference)),
                  rated,
                  rankingPreference,
                )
            // The one that counts most stands on the row. On an unranked list they only say there is nothing to go on.
            const why = showsMatch ? reasons[0] : undefined
            const moreReasons = why ? reasons.slice(1) : reasons
            const prediction = detailsLocked ? null : menuPrediction(m, scoredBy, rankingPreference, tastePrior)
            // Their own score for this bottle, however few wines they have rated.
            const ownScore = !detailsLocked && m.cellarWine ? compositeScore(m.cellarWine, rankingPreference) : 0
            const own = ownScore > 0
            const friends = findFriendRatings(
              {
                name: m.wineName ?? m.line,
                winery: m.winery,
                extraText: `${m.line} ${m.description ?? ''}`,
              },
              friendWines,
            )
            // Friends who had this very wine help to choose; friends who had one like it can wait.
            const friendsFirst = friends !== null && (detailsLocked || friends.level === 'wine')
            // Pro reads their own score in the reason, word for word. Free accounts keep the locked line.
            const likely = prediction && !(own && pro && why) && (
              <PredictedScore
                plain
                prediction={prediction}
                // A wine that can't be matched says it as the add form does (#960).
                basisLine={m.fallback ? undefined : likelyBasis(prediction, card.topPick || !friendsFirst ? why : undefined)}
                ratedVintage={m.cellarVintage}
                locked={!pro}
                onUpgrade={() => onUpgrade()}
              />
            )
            const findBottle = (
              <ShopForWine
                target={{
                  name: m.wineName || m.line,
                  winery: m.winery,
                  vintage: m.vintage,
                }}
                wineName={m.wineName || m.line}
                variant="text"
              />
            )
            return (
              <li
                className={`menu-result${card.topPick ? ' is-pick' : ''}${showsMatch ? '' : ' is-unranked'}${open ? ' is-open' : ''}${detailsLocked ? ' is-locked' : ''}`}
                key={key}
              >
                <div className="menu-row">
                  {card.topPick && <span className="best-pick">Top pick</span>}
                  {showsMatch && (
                    <div className={`menu-score ${scoreClass(m.score)}`}>
                      <span aria-hidden="true">{m.score}%</span>
                      <span className="menu-score-label" aria-hidden="true">match</span>
                      {/* A screen reader drops a label on a plain box, so the words are text. */}
                      <span className="visually-hidden">{m.score}% match</span>
                    </div>
                  )}
                  <p className="menu-line">
                    {detailsLocked ? (
                      menuName(m)
                    ) : (
                      <button
                        type="button"
                        className="menu-open"
                        aria-expanded={open}
                        aria-controls={open ? detailId : undefined}
                        onClick={() => toggleTaste(wineKey(key))}
                      >
                        {menuName(m)}
                        {!card.topPick && <IconChevron className="ui-icon menu-open-chevron" size={16} />}
                      </button>
                    )}
                  </p>
                  <div className="menu-facts">
                    <div className="menu-why">
                      {card.unknown && <p className="menu-unscored">Not enough to match this one</p>}
                      {why && (
                        <p className="menu-reason">
                          {own && <span className="score-given-mark" style={scoreTextStyle(ownScore)} aria-hidden="true" />}
                          {why}
                        </p>
                      )}
                      {!detailsLocked && unranked && lastTaste && (
                        <p className="menu-reason">Usually {[...tasteWords, lastTaste].join(', ').toLowerCase()}</p>
                      )}
                      {card.topPick && likely}
                      {friendsFirst && <FriendRatingsLine compact ratings={friends} />}
                      {detailsLocked && <div className="menu-result-links">{findBottle}</div>}
                    </div>
                    {m.price && (
                      <p className="menu-price">
                        <span className="visually-hidden">Price </span>
                        {priceLines(m.price).map((line) => (
                          <span className="menu-price-value" key={line}>{line}</span>
                        ))}
                      </p>
                    )}
                  </div>
                  {card.topPick && !detailsLocked && (
                    <span className="menu-more" aria-hidden="true">
                      {open ? 'Less' : lastTaste ? 'Taste, save or share' : 'Save or share'}
                      <IconChevron className="ui-icon menu-open-chevron" size={16} />
                    </span>
                  )}
                </div>
                {open && (
                  <div className="menu-detail" id={detailId}>
                    {!card.topPick && likely}
                    {moreReasons.length > 0 && (
                      <ul className="menu-reasons">
                        {moreReasons.map((r) => (
                          <li className="menu-reason" key={r}>{r}</li>
                        ))}
                      </ul>
                    )}
                    {m.description && (
                      <p className="menu-desc">
                        {state.source === 'menu' && <span className="menu-taste-label">The menu says: </span>}
                        {m.description}
                      </p>
                    )}
                    {!friendsFirst && <FriendRatingsLine compact ratings={friends} />}
                    {taste && lastTaste && (
                      <div className={`menu-taste${tasteOpen ? ' open' : ''}`}>
                        <button
                          type="button"
                          className="menu-taste-toggle"
                          aria-expanded={tasteOpen}
                          aria-controls={tastePanelId}
                          onClick={() => toggleTaste(key)}
                        >
                          <span className="menu-taste-summary">
                            <span className="menu-taste-label">Typical {taste.basedOn}:</span> {tasteWords.map((word) => `${word}, `)}
                            <span className="menu-taste-end">
                              {lastTaste} <IconChevron className="ui-icon menu-taste-chevron" size={16} />
                            </span>
                          </span>
                        </button>
                        <div className="menu-taste-panel" id={tastePanelId} inert={!tasteOpen}>
                          <div className="menu-taste-panel-inner">
                            <TasteDisplay taste={taste.taste} />
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="menu-result-actions">
                      {onAddToCellar && (
                        <button
                          type="button"
                          className={`btn ghost menu-save-btn ${cellarBtn.inCellar ? 'saved' : ''}`}
                          disabled={cellarBtn.inCellar}
                          onClick={() => {
                            session.startAdding(key, cellarDraft)
                            onAddToCellar(cellarDraft)
                          }}
                        >
                          {cellarBtn.label}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn ghost menu-save-btn ${saved ? 'saved' : ''}`}
                        disabled={saved || saving}
                        onClick={() => handleSaveToWishlist(m, key)}
                      >
                        <IconBookmark size={16} filled={saved} />
                        {saved ? SAVED_LABEL : saving ? 'Saving…' : pro ? 'Save to try' : 'Save · Pro'}
                      </button>
                      {/* Secondary actions read as links under the two buttons. */}
                      <div className="menu-result-links">
                        {/* The share card leads with the match, so an unranked list has none to share. */}
                        {card.canShare && (
                          <button type="button" className="link-btn" onClick={() => setShareInput(menuMatchShareInput(m))}>
                            Share this pick
                          </button>
                        )}
                        {findBottle}
                      </div>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {state.phase === 'results' && state.source === 'shelf' && (
        <div className="shelf-more">
          <p className="shelf-more-note">Missing a bottle?</p>
          <div className="shelf-more-actions">
            <button
              type="button"
              className="btn ghost"
              onClick={() => pickPhoto('shelf', true)}
            >
              Add another photo
            </button>
            {onScanBottle && (
              <button type="button" className="btn ghost" onClick={onScanBottle}>
                Scan just that label
              </button>
            )}
          </div>
        </div>
      )}
      <ShareWineCardSheet
        open={shareInput != null}
        input={shareInput}
        onClose={() => setShareInput(null)}
      />
    </div>
  )
}
