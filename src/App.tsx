import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { computeTastingRhythm } from './lib/tastingRhythm'
import { WINE_TYPES, type RankingPreference, type SortKey, type Wine, type WineDraft, type WineFormPart, type WineType } from './types'
import { loadWines, saveWines } from './storage'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from './config'
import { canAddTriedWine, isFreeCellarFullError } from './lib/cellarLimits'
import { CONTENT_REJECTED_MESSAGE } from './lib/contentFilter'
import { REFERRAL_MENU_SCAN_BONUS } from './lib/referrals'
import { applyProfilePlan, createProfileOrder, hasSavedPlan, loadSavedPro, noteUnconfirmedOpen, planFromProfile, saveUnlockedPro } from './pro'
import { ACCOUNT_EVENT, FRIENDS_PUSH_EVENT, SCAN_EVENT, takePendingScan } from './lib/mobileDeepLinks'
import { oneUsePhoto, type OneUsePhoto } from './lib/oneUsePhoto'
import { PUSH_NAV_EVENT, signOutOfPush } from './lib/pushNotifications'
import { usePushNotifications } from './lib/usePushNotifications'
import { hideNativeSplashOnce, onLaunchComplete } from './lib/nativeSplash'
import {
  hideNativeTabBar,
  isNativeIosTabBar,
  selectNativeTab,
  setNativeTabBarSelectHandler,
  syncNativeTabBar,
  type NativeTabId,
} from './lib/nativeTabBar'
import { adsDebugProbeEnabled, adsEnabledForAccount } from './lib/adConfig'
import { AdBannerProbe } from './components/AdBannerProbe'
import { setBannerAdDebug } from './lib/bannerAdDebug'
import { refreshBannerMargin, startBannerAds, stopBannerAds } from './lib/bannerAds'
import { useUpdateRequired } from './lib/minVersion'
import { isNativeApp } from './lib/platform'
import { dropSharedFile, sharedFileInApp } from './lib/sharedFile'
import { saySharedFileWaits, somethingOpen, unsaySharedFileWaits, useScreenClear, useSharedFile } from './lib/useSharedFile'
import { notePaywallSource, setUserProperties, track, type PaywallSource, type WineAddMethod } from './lib/analytics'
import { keepMenuScan, menuScanSession } from './lib/menuScanSession'
import { askStoreForPro, isStoreBillingConfigured } from './lib/revenueCat'
import { isUnlinked, mayCheckLink, type ProLink, type ProRefusal } from './lib/proLink'
import type { ProUnlock } from './components/useProCheckout'
import { useAuth } from './context/AuthContext'
import type { AddWineDestination } from './lib/addWine'
import { AuthScreen } from './components/AuthScreen'
import { NewPasswordScreen } from './components/NewPasswordScreen'
import { CellarFilterBar } from './components/CellarFilterBar'
import { WineCard } from './components/WineCard'
import { WishlistCard } from './components/WishlistCard'
import { ScanPourOverlay } from './components/ScanPourOverlay'
import {
  IconBarChart,
  IconChatBubble,
  IconCellarList,
  IconChevron,
  IconShare,
  IconEllipsis,
  IconLock,
  IconPlus,
} from './components/icons/UiIcons'
import { Avatar } from './components/Avatar'
import { NotificationsBell } from './components/NotificationsBell'
import { FriendCellarView } from './components/FriendCellarView'
import { inYourCellar, possessive } from './lib/scoresTogether'
import { requestNotificationsRefresh } from './lib/notificationsRefresh'
import { LoadError } from './components/LoadError'
import { UnsentChanges, UnsentStatus } from './components/UnsentChanges'
import { showsUnsent, unsentMessage } from './lib/unsentChanges'
import { useUnsentChanges } from './lib/useUnsentChanges'
import { ViewLoading } from './components/ViewLoading'
import { headerName } from './lib/displayName'
import { namePromptShouldShow, snoozeNamePrompt } from './lib/namePrompt'
import { TOP_LIST_MIN, TOP_LIST_SIZE, topListEntries, topListTitle } from './lib/topList'
import { shareTopList } from './lib/topListShare'
import { scheduleHowWasIt } from './lib/howWasIt'
import { useAccountCellar } from './lib/useAccountCellar'
import { useHowWasIt } from './lib/useHowWasIt'
import { fetchPushNotificationPrefs } from './lib/pushPrefs'
import { CellarSkeleton } from './components/CellarSkeleton'
import { cellarBands } from './lib/cellarBands'
import { countMatches,
  NO_CELLAR_FILTERS,
  isPriceFilterActive,
  priceBoundsFromWines,
  wineMatchesFilters,
  wineMatchesSearch,
  type CellarFilters,
  type PriceRange,
} from './lib/cellarFilters'
import { ProPaywallSheet } from './components/ProPaywallSheet'
import { BackButton } from './components/BackButton'
import { playPopIn, playPopOut, playPushIn, playTitleIn, startPageTransition, noteLeaving } from './lib/navMotion'
import { SETTINGS_SECTION_TITLES, type AccountSettingsSection } from './components/accountSettings'
import {
  BadgeUnlockToasts,
  createBadgeToastItems,
  createJourneyToastItems,
  type MilestoneToastItem,
} from './components/BadgeUnlockToasts'
import {
  createLevelUpToast,
  createXpGainToast,
  XpFeedbackToasts,
  type XpFeedbackToastItem,
} from './components/XpFeedbackToasts'
import { computePlayerXpDelta, decideXpCellarFeedback } from './lib/playerXpFeedback'
import { RankingPreferenceModal } from './components/RankingPreferenceModal'
import { hapticSuccess, hapticTap } from './lib/haptics'
import { TasteQuiz } from './components/TasteQuiz'
import { TasteQuizPrompt } from './components/TasteQuizPrompt'
import { formatAverageNumber } from './lib/scoreScale'
import { handleTabTap, SheetLoading } from './lib/tabTap'
import { ACTION_TOAST_MS, askConfirm, dismissToast, failureMessage, LONG_TOAST_MS, isNetworkError, isTemporaryFailure, isUnanswered, mayBeThisChange, showError, showToast } from './lib/feedback'
import { YearInWine } from './components/YearInWine'
import { YearRecapEntry } from './components/YearRecapEntry'
import { buildYearProgress } from './lib/yearProgress'
import { SCREENSHOT_EVENT, SCREENSHOT_MODE, SCREENSHOT_OPENED_TAG, type ScreenshotScreen } from './lib/screenshotMode'
import { ocrCoresFor, type OcrCore } from './lib/ocrCheck'
import { computePlayerLevel } from './lib/playerLevel'
import {
  buildYearInWine,
  dismissRecapBanner,
  hasYearToRecap,
  isRecapBannerDismissed,
  isRecapSeason,
  isYearSoFar,
  recapYearFor,
} from './lib/yearInWine'
import { CellarExample } from './components/CellarExample'
import { ImportHistorySheet, type ImportArrival } from './components/ImportHistorySheet'
import { refreshFreeScansLeft } from './lib/freeScans'
import { retryScanReturns, settleScanReturns } from './lib/scanReturns'
import { isUnrated, MAX_IMPORT_WINES, type ImportPreview, type ImportSource } from './lib/wineImport'
import { UserGuide } from './components/UserGuide'
import { dismissCellarExample, hasDismissedCellarExample, cellarExampleVisible } from './lib/cellarExample'
import {
  markUserGuideSeen,
  shouldOpenUserGuide,
  USER_GUIDE_STEPS,
} from './lib/userGuide'
import { bulkUpsertWines, deleteWine, ensureWineId, fetchCellarWines, fetchFriendsTriedWines, fetchWines, fetchWinesById, pourMayBeSent, qualifyInvite, readWinePours, replaceWinePours, UPSERT_BATCH, upsertWine, upsertWinesTogether } from './lib/wineDb'
import { NoAnswerError, LINK_WAIT_MS, SAVE_WAIT_MS, STORE_WAIT_MS, withTimeLimit } from './lib/timeLimit'
import {
  flushOutbox,
  hasUnsentPhotos,
  holdDelete,
  holdUpsert,
  letGo,
  type OutboxEntry,
  loadOutbox,
  applyOutbox,
  markWaiting,
  endWaiting,
  waitingForPro,
  outboxEntryId,
  queueDelete,
  queueUpsert,
  queueWhatFits,
  saveOutbox,
} from './lib/cellarSync'
import { parseDecantiExport } from './lib/decantiExport'
import { normalizeWinePhotos } from './lib/wineMoments'
import { normalizePours, pourDays, timesTried, withoutPour } from './lib/winePours'
import { createFriendCircle, friendIdsOf, type FriendsRead } from './lib/friendCircle'
import { fetchFriendships, type Friendship } from './lib/friendsDb'
import { formatWithFriendsNames } from './lib/wineWithFriends'
import { fetchCompletedJourneysForUsers } from './lib/journeyDb'
import {
  consumeCatchUpTestingFlag,
  evaluateBadgeProgressChange,
  hydrateEarnedBadgeTiers,
  loadEarnedBadgeTiers,
  lockedBadgeSnapshot,
  saveEarnedBadgeTiers,
  snapshotFromBadgeInput,
  type BadgeTierSnapshot,
  type BadgeUnlock,
} from './lib/badgeUnlocks'
import { syncEarnedBadgeTiersWithCellar } from './lib/badgeDb'
import { createProgressUpload } from './lib/progressUpload'
import { detectNewJourneyCompletions } from './lib/journeys'
import {
  loadCompletedJourneysLocal,
  saveCompletedJourneysLocal,
  syncJourneyCompletions,
} from './lib/journeyDb'
import type { BadgeInput } from './lib/badges'
import {
  fetchMyProfile,
  PROFILE_CHANGED_EVENT,
  fetchTastePrior,
  saveTastePrior,
  updateRankingPreference,
  type UserProfile,
} from './lib/profileDb'
import { answeredRead, nameLoad, startedRead, unansweredRead, type ProfileRead } from './lib/nameLoad'
import { prepareReferralForSession, retryReferralQualification } from './lib/referrals'
import { acceptGuestCarryOver, answerGuestCarryOver, clearGuestCarryOver, declineGuestCarryOver, earlierTries, keepOfferFor, offerGuestCarryOver, onGuestCopyForgotten, saveGuestCarryOver } from './lib/guestCarryOver'
import { NEEDS_CONNECTION, refuseWithoutConnection } from './lib/accountAway'
import { deleteLoginOf } from './lib/deleteAccount'
import { unsentChangesQuestion } from './lib/endedAccount'
import { useOnline } from './lib/useOnline'
import { NeedsConnection } from './components/NeedsConnection'
import { NamePromptCard } from './components/NamePromptCard'
import { GuestSaveCard } from './components/GuestSaveCard'
import { dismissGuestNudge, guestNudgeDue } from './lib/guestNudge'
import { becameTopWine } from './lib/sharePrompt'
import { maybeRequestStoreReview } from './lib/storeReview'
import type { ShareWineCardInput } from './lib/shareWineCard'
import { ShareWineCardSheet } from './components/ShareWineCardSheet'
import { RankReveal } from './components/RankReveal'
import { predictScore } from './lib/predictScore'
import {
  hasSkippedTasteQuiz,
  isUserIntent,
  loadLocalTastePrior,
  markTasteQuizSkipped,
  newerTastePrior,
  saveLocalTastePrior,
  type TastePrior,
} from './lib/tasteQuiz'
import { photoMover, withPhotoMoved, type PhotoMove } from './lib/movedPhotos'
import { loadHeldBackWines, plainWine, saveHeldBackWines, type HeldWine } from './lib/heldBackWines'
import { addedToast, arrivedImports, asNow, compareHeld, holdOffered, importCompleted, mergeHeld, fullNow, notAdded, offerList, othersWait, ratedOnto, setApart, splitOffer, stillNew, takeWaiting, waitingScores, type CellarWine, type Rating } from './lib/heldImport'
import { purchasePending } from './lib/pendingPurchase'
import { UploadLocalWinesSheet } from './components/UploadLocalWinesSheet'
import { isFirstScore, rankPlacement, type RankPlacement } from './lib/rankReveal'
import { discardLocalProgressIfReset } from './lib/progressReset'
import { setActiveProgressUser } from './lib/progressStorage'
import { isSupabaseConfigured, tokenHolds } from './lib/supabase'
import {
  applyCompositeRating,
  compareByRank,
  compositeScore,
  favoriteRatingValue,
  wineEnjoyment,
  isWineFavorite,
  needsRankingPreferenceSetup,
  rankingPromptAccount,
  rankingPromptShouldOpen,
  rankingPromptSkippedFor,
  rankingPromptSnoozedAt,
  resolveRankingPreference,
  saveLocalRankingPreference,
  snoozeRankingPrompt,
} from './lib/ranking'
import { sortPrice } from './lib/winePrice'
import {
  filterTagsForCellar,
} from './lib/tastingTags'
import {
  friendWineToTriedDraft,
  friendWineToWishlist,
  hasType,
  isWishlistDuplicate,
  triedCount,
  triedWines,
  wishlistCount,
  wishlistIdentityKey,
  wishlistWines,
} from './lib/wishlist'

// Screens that only some sessions open load on demand, so the first paint
// ships less JavaScript.
const loadWineForm = () => import('./components/WineForm')
const loadScanHub = () => import('./components/ScanHub')
const WineForm = lazy(() => loadWineForm().then((m) => ({ default: m.WineForm })))
const ScanHub = lazy(() => loadScanHub().then((m) => ({ default: m.ScanHub })))
const Insights = lazy(() => import('./components/Insights').then((m) => ({ default: m.Insights })))
const StatsTeaser = lazy(() => import('./components/StatsTeaser').then((m) => ({ default: m.StatsTeaser })))
const FriendsPanel = lazy(() => import('./components/FriendsPanel').then((m) => ({ default: m.FriendsPanel })))
const PickLovedWines = lazy(() => import('./components/PickLovedWines').then((m) => ({ default: m.PickLovedWines })))
const ProfileScreen = lazy(() => import('./components/ProfileScreen').then((m) => ({ default: m.ProfileScreen })))
// Screenshot builds only. The env check is inline so a normal build folds it to
// null and leaves out the check screen and its sample label image.
const OcrCheckScreen =
  import.meta.env.VITE_SCREENSHOT_MODE === '1' ? lazy(() => import('./screenshot/OcrCheckScreen')) : null
const loadScreenshotEvidence =
  import.meta.env.VITE_SCREENSHOT_MODE === '1' ? () => import('./lib/screenshotEvidence') : null
const loadSampleScreens =
  import.meta.env.VITE_SCREENSHOT_MODE === '1' ? () => import('./screenshot/sampleScreens') : null

/** Rated wines before we ask whether taste or value matters more. */
const RANKING_QUESTION_AFTER = 3
/** How long a profile load may go without an answer before this open counts as one that couldn't read it. */
const PROFILE_QUIET_MS = 10_000

/** Search, sort and filters appear once a list is long enough to need them. */
const CELLAR_TOOLS_MIN = 5

const SAVED_ON_PHONE = "Saved on this phone. It goes to your account when you're back online."
/** For a member the server has missed: being online isn't enough (#586). */
const SAVED_UNTIL_PRO = 'Saved on this phone. It reaches your account once Pro is linked.'
const REMOVED_ON_PHONE = "Removed on this phone. It comes off your account when you're back online."
/** "Trying…" shows for at least this long after a tap on Try again. */
const TRYING_MS = 600
/** Copying photos starts this long after the last change to the cellar (#947). */
const COPY_PHOTOS_AFTER_MS = 3000
const NO_COPY = "Your cellar will show when you're back online."

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'rating', label: 'Best first' },
  { key: 'price', label: 'Highest price' },
  { key: 'name', label: 'A to Z' },
  { key: 'vintage', label: 'Newest vintage' },
  { key: 'addedAt', label: 'Recently added' },
]

type View = 'cellar' | 'scan' | 'insights' | 'friends' | 'more' | 'profile'
type CellarSegment = 'tried' | 'wishlist'
/**
 * Wines to bring into the account. `fromGuest`: kept for it since a guest left them; otherwise this device's own.
 * `behindPro`: comes back when the Pro sheet closes, because the phone couldn't hold them.
 * `again`, `last`: see `earlierTries`.
 * `failed`: a tap to add them didn't work since the sheet opened; `unanswered`: some may be in all the same.
 */
type WineOffer = { wines: HeldWine[]; fromGuest: boolean; behindPro?: true; again?: 'refused' | 'unanswered'; last?: boolean; failed?: 'refused' | 'unanswered' }

const VIEW_PAGE_TITLES: Record<View, string> = {
  cellar: 'Cellar',
  scan: 'Add',
  insights: 'Stats',
  friends: 'Social',
  more: 'More',
  profile: 'Profile',
}

function sortWines(list: Wine[], sortKey: SortKey, rankingPreference: RankingPreference): Wine[] {
  return [...list].sort((a, b) => {
    switch (sortKey) {
      case 'name':
        return a.name.localeCompare(b.name)
      case 'vintage':
        return (b.vintage ?? 0) - (a.vintage ?? 0)
      case 'price':
        return sortPrice(b) - sortPrice(a)
      case 'addedAt':
        return b.addedAt - a.addedAt
      default:
        return compareByRank(a, b, rankingPreference)
    }
  })
}

const demoScanOverlay =
  import.meta.env.DEV &&
  (new URLSearchParams(window.location.search).get('demoScan') as 'menu' | 'label' | null)

const GUEST_CELLAR_REASON = 'A guest cellar is lost if you delete the app or change phones. Add a login to keep it.'

function FreeWinesUsed({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button type="button" className="cellar-foot-line cellar-free-used" onClick={onClick}>
      {count} of {FREE_WINE_LIMIT} free wines used
      <IconChevron size={14} />
    </button>
  )
}

export default function App() {
  const {
    loading: authLoading,
    user,
    offlineMode,
    signOut: endAccount,
    exitOffline,
    configured,
    passwordRecovery,
    passwordPending,
    isGuest,
    emailCode,
    setEmailCodeOpen,
    session,
    away,
    retryAccount,
    canLeave,
    leaveSavedAccount,
    accountEnded,
    leaveEndedAccount,
    resetLinkError,
    clearResetLinkError,
  } = useAuth()
  /** Signing out also turns this phone's notifications off (#646). */
  const signOut = (...given: Parameters<typeof endAccount>) => signOutOfPush(() => endAccount(...given))
  const cloudUser = user && !offlineMode ? user : null
  setActiveProgressUser(cloudUser?.id ?? null)

  const {
    wines,
    setWines,
    cellarReady,
    cellarPending,
    cellarLoading,
    cellarLoadFailed,
    cellarShown,
    cellarSource,
    catchingUp,
    retryCellar,
  } = useAccountCellar({
    userId: cloudUser?.id ?? null,
    away,
    deviceOnly: offlineMode,
    discardIfReset: discardLocalProgressIfReset,
    sendQueued: () => flushCellarOutboxRef.current(),
    fetchWines,
    onSignedOut: () => setUploadOffer(null),
    onDiscarded: (userId) => {
      saveHeldBackWines(userId, null)
      unkeptWinesRef.current.delete(userId)
      setProgressResetTick((tick) => tick + 1)
    },
    onLoaded: (userId, cloud, discarded) => {
      const local = discarded ? [] : loadWines()
      // An earlier tap may have saved some of them, and only the answer was lost: those are done (#946).
      answerGuestCarryOver(userId, cloud)
      const has = new Set(cloud.map((wine) => wine.id))
      setUploadOffer((offer) => (offer?.fromGuest && offer.wines.every((wine) => has.has(wine.id)) ? null : offer))
      // A guest signed in to another account, or lost theirs: offer their wines here.
      const carried = offerGuestCarryOver(userId, undefined, isGuest)
      if (carried) {
        const earlier = earlierTries(userId, carried)
        // One that waits behind the Pro sheet stays behind it through this load, and one that is open reads as it did.
        setUploadOffer((offer) => ({ ...earlier, ...(offer?.fromGuest && { again: offer.again, last: offer.last, failed: offer.failed }), wines: carried, fromGuest: true, behindPro: offer?.behindPro }))
      } else if (cloud.length === 0 && local.length > 0) {
        // Ask in the app, not with a browser dialog. The account shows its own
        // (empty) cellar until the person decides; the device copy is kept.
        setUploadOffer((offer) => ({ wines: local, fromGuest: false, failed: offer?.fromGuest ? undefined : offer?.failed }))
      }
      void flushCellarOutboxRef.current()
    },
    onFailed: () => void flushCellarOutboxRef.current(),
  })
  /** The account can be used: anything sent for it goes through (#452). */
  const accountOnline = Boolean(cloudUser) && !away && !catchingUp
  const accountOnlineRef = useRef(accountOnline)
  accountOnlineRef.current = accountOnline
  const awayRef = useRef(away)
  awayRef.current = away
  const sessionRef = useRef(session)
  sessionRef.current = session
  const cellarLoadingRef = useRef(cellarLoading)
  cellarLoadingRef.current = cellarLoading
  const cellarSourceRef = useRef(cellarSource)
  cellarSourceRef.current = cellarSource
  const phoneOnline = useOnline()
  /** The account whose held wines were sent for Pro and didn't get in yet. */
  const heldWaitingRef = useRef<string | null>(null)
  const heldWaits = () => heldWaitingRef.current !== null && heldWaitingRef.current === accountRef.current && proRef.current
  /** Changes the account hasn't taken, sent again until it does (#524). */
  const unsentChanges = useUnsentChanges({
    userId: cloudUser?.id ?? null,
    canSend: accountOnline && phoneOnline,
    resend: () => void flushCellarOutboxRef.current(true),
    alsoWaiting: heldWaits,
  })
  const unsentShown = showsUnsent({
    count: unsentChanges.count,
    signedIn: Boolean(cloudUser),
    away: !accountOnline,
    phoneOnline,
    cellarShown,
    cellarLoadFailed: cellarLoadFailed !== null,
  })
    ? unsentChanges.count
    : 0
  /** The phone has no copy of this account's cellar: what is on screen is only what was added here since (#452). */
  const cellarUnknown = Boolean(cloudUser) && !cellarShown
  const noCopy = cellarUnknown && cellarLoadFailed !== null
  const cellarUnknownRef = useRef(cellarUnknown)
  cellarUnknownRef.current = cellarUnknown
  /** For what only the server can show, said instead of an empty list. */
  const cantConnect = Boolean(cloudUser) && (away !== null || catchingUp || !phoneOnline)
  const [friendWines, setFriendWines] = useState<Wine[]>([])
  const [friendCompletedJourneys, setFriendCompletedJourneys] = useState<Set<string>>(() => new Set())
  const [friendView, setFriendView] = useState<{
    id: string
    name: string
    avatarUrl?: string
    focusWineId?: string
  } | null>(null)
  const [friendCellarLoading, setFriendCellarLoading] = useState(false)
  const [lovedWinesOpen, setLovedWinesOpen] = useState(false)
  // Wines saved on this device when someone signs in to an empty account.
  const [uploadOffer, setUploadOffer] = useState<WineOffer | null>(null)
  const offerSplit = useMemo(() => uploadOffer && splitOffer(uploadOffer.wines, wines), [uploadOffer, wines])
  // The guest has deleted their account: their wines are no longer offered (#768). Never those
  // this account tapped to add (#946), nor while the sheet slides away on its answer.
  useEffect(
    () => onGuestCopyForgotten((gone) => {
      if (document.querySelector('.is-closing > .upload-local-sheet')) return
      setUploadOffer((offer) => {
        const left = offer?.wines.filter((wine) => !gone.has(wine.id)) ?? []
        return offer && left.length > 0 ? { ...offer, wines: left } : null
      })
    }),
    [],
  )
  const [historyImportOpen, setHistoryImportOpen] = useState(false)
  const [uploadBusy, setUploadBusy] = useState(false)
  // Each by account: one that is left while its wines are on their way never touches the next one's (#877).
  /** The upload of the wines held for Pro, while it runs, so they are never sent twice. It gives the ones that got in. */
  const heldUploadsRef = useRef(new Map<string, Promise<HeldWine[]>>())
  /** Scores that went onto the cellar's wines in tries that didn't get everything in, to say at the end. */
  const scoredRef = useRef(new Map<string, { rated: string[]; already: number }>())
  /** Whose import is being saved. */
  const importsSavingRef = useRef(new Set<string>())
  /** Held wines the phone had no room for: they wait here, until the app closes. */
  const unkeptWinesRef = useRef(new Map<string, HeldWine[]>())
  /** How the wines of "Go Pro" on the open import sheet are doing; null when it wasn't tapped. */
  const [importArrival, showImportArrival] = useState<ImportArrival | null>(null)
  const importArrivalRef = useRef<ImportArrival | null>(null)
  const setImportArrival = useCallback((next: ImportArrival | null) => {
    importArrivalRef.current = next
    showImportArrival(next)
  }, [])
  /** What the store said about linking, for after the import sheet: over it, it would hide what happened to the wines. */
  const waitingSyncNoteRef = useRef<string | null>(null)
  const closeHistoryImport = useCallback(() => {
    // Wines that got in mean it is linked by now.
    const note = importArrivalRef.current?.state === 'added' ? null : waitingSyncNoteRef.current
    waitingSyncNoteRef.current = null
    setHistoryImportOpen(false)
    setImportArrival(null)
    if (note) showToast(note, 'info', LONG_TOAST_MS)
  }, [setImportArrival])
  /** Whose Social tab is on screen, loaded while there was a connection. */
  const socialSeenRef = useRef<string | null>(null)
  const [progressResetTick, setProgressResetTick] = useState(0)
  // Held with the account it is for, and read from the phone on the very render
  // where the account changes, so nobody is painted with the wrong plan (#462).
  const accountId = cloudUser?.id ?? null
  const [heldPlan, setPlan] = useState(() => ({ accountId, pro: loadSavedPro(accountId, offlineMode) }))
  let plan = heldPlan
  if (plan.accountId !== accountId) {
    plan = { accountId, pro: loadSavedPro(accountId, offlineMode) }
    setPlan(plan)
  }
  const pro = plan.pro
  // The import on screen was picked for the account that was open (#877).
  useEffect(
    () => () => {
      waitingSyncNoteRef.current = null
      closeHistoryImport()
    },
    [accountId, closeHistoryImport],
  )
  /** Read after a wait, when the plan may have changed. */
  const proRef = useRef(pro)
  proRef.current = pro
  const [view, setView] = useState<View>('cellar')
  const [accountHighlight, setAccountHighlight] = useState(false)
  const [paywallSource, setPaywallSource] = useState<PaywallSource | null>(null)
  const closePaywall = useCallback(() => setPaywallSource(null), [])
  const [profileSettingsSection, setProfileSettingsSection] =
    useState<AccountSettingsSection>('menu')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<WineType | 'All'>('All')
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [favoriteFilter, setFavoriteFilter] = useState(false)
  const [priceFilter, setPriceFilter] = useState<PriceRange | null>(null)
  // Tried opens in rank order, so the rank badges read 1, 2, 3 down the list.
  const [sortKey, setSortKey] = useState<SortKey>('rating')
  // Want to try has no ranks and falls back to Recently added. Coming back to
  // Tried returns to rank order unless the person picked a sort themselves.
  const [sortPicked, setSortPicked] = useState(false)
  const pickSort = useCallback((key: SortKey) => {
    setSortKey(key)
    setSortPicked(true)
  }, [])
  const [cellarSegment, setCellarSegment] = useState<CellarSegment>('tried')
  const [formMode, setFormMode] = useState<'tried' | 'wishlist'>('tried')
  const [formOpen, setFormOpen] = useState(false)
  /** The part of the form that was asked for, for this opening only. */
  const [formOpenAt, setFormOpenAt] = useState<WineFormPart>()
  /** The form opens on a label scan: true asks for the photo, a file is the photo. */
  const [autoOpenScan, setAutoOpenScan] = useState<boolean | OneUsePhoto>(false)
  const [editing, setEditing] = useState<WineDraft | null>(null)
  const [formCreate, setFormCreate] = useState(false)
  /** The prefill in the form came from a menu scan. */
  const [formFromScan, setFormFromScan] = useState(false)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [profileLoaded, setProfileLoaded] = useState(false)
  /** The account whose whole plan has been read. A save answers without the invite end date, so it doesn't count. */
  const [planReadFor, setPlanReadFor] = useState<string | null>(null)
  /** The account the server has said isn't Pro while the screen says it is (#603). */
  const [proRefused, setProRefused] = useState<ProRefusal | null>(null)
  const [profileRetry, setProfileRetry] = useState(0)
  /** The account the server calls free while the store hasn't answered in time: free enough for ads. */
  const [freeUnlessStore, setFreeUnlessStore] = useState<string | null>(null)
  /** The account whose profile was read and shown while the store is still being asked (`STORE_WAIT_MS`). */
  const [shownBeforeStore, setShownBeforeStore] = useState<string | null>(null)
  /** For what only waits to be drawn. Whatever acts on the plan waits for `profileLoaded`: the load isn't over (#564). */
  const profileReady = profileLoaded || (accountId !== null && shownBeforeStore === accountId)
  /** Keeps a slow profile read from undoing what came after it. */
  const [profileOrder] = useState(createProfileOrder)
  /** The latest launch load: whose profile, and how it went. Any read that answers counts. */
  const profileLoadRef = useRef<{ userId: string; state: 'loading' | 'loaded' | 'failed' } | null>(null)
  /** The same load as the screen shows it, so that Edit profile can say the name didn't come (#643). */
  const [profileRead, setProfileRead] = useState<ProfileRead | null>(null)
  /** Whose launch check has had its answer this sign-in, store included. An edit's own profile read isn't one (#564). */
  const launchCheckedRef = useRef<string | null>(null)
  const launchRunningRef = useRef(false)
  const [launchChecked, setLaunchChecked] = useState<string | null>(null)
  /** The account this open has already been counted for, as one that couldn't read the profile. */
  const unconfirmedOpenRef = useRef<string | null>(null)
  const [tastePrior, setTastePrior] = useState<TastePrior | null>(null)
  const [tastePriorLoaded, setTastePriorLoaded] = useState(false)
  const [tasteQuiz, setTasteQuiz] = useState<{ retake: boolean; fromResults?: boolean } | null>(null)
  const [yearRecapOpen, setYearRecapOpen] = useState(false)
  // Screenshot builds only: the OCR check opened by the ocr or ocr-plain screen.
  const [ocrCheck, setOcrCheck] = useState<{ cores: OcrCore[]; run: number } | null>(null)
  const [recapBannerDismissed, setRecapBannerDismissed] = useState(() =>
    isRecapBannerDismissed(recapYearFor()),
  )
  const [launchComplete, setLaunchComplete] = useState(() => !isNativeApp())
  const [guideOpen, setGuideOpen] = useState(false)
  const [guideStep, setGuideStep] = useState(0)
  const exampleUserId = cloudUser?.id ?? null
  const [exampleDismissed, setExampleDismissed] = useState(() =>
    hasDismissedCellarExample(exampleUserId),
  )
  const guideBootedRef = useRef(false)
  const guideOpenRef = useRef(false)
  guideOpenRef.current = guideOpen
  const forceGuide =
    import.meta.env.DEV && new URLSearchParams(window.location.search).has('guide')
  const [rankingSetupOpen, setRankingSetupOpen] = useState(false)
  const [rankingSetupBusy, setRankingSetupBusy] = useState(false)
  // "Not now" hides the ranking question for the rest of this session, for the
  // account that chose it (sign-out doesn't reload, so it is keyed by account);
  // the week-long snooze across launches lives in localStorage (ranking.ts).
  const [rankingSkippedBy, setRankingSkippedBy] = useState<string | null>(null)
  const rankingPromptShownForRef = useRef<string | null>(null)
  const [savingFriendWishlistKey, setSavingFriendWishlistKey] = useState<string | null>(null)
  const [friendCount, setFriendCount] = useState(0)
  const [referralNotice, setReferralNotice] = useState('')
  const [topShare, setTopShare] = useState<ShareWineCardInput | null>(null)
  const topShareRef = useRef<ShareWineCardInput | null>(null)
  // After a new tried wine is saved: where it landed. Points, level-up and the
  // store review wait until this closes, so only one thing asks for attention.
  const [rankReveal, setRankReveal] = useState<{ wine: Wine; placement: RankPlacement } | null>(null)
  const pendingReviewRef = useRef<(() => void) | null>(null)
  // How the open add-wine form was reached, for the wine_added event.
  const formMethodRef = useRef<WineAddMethod>('manual')
  const [friendCountLoaded, setFriendCountLoaded] = useState(false)
  /** Friends' names, and their rated bottles for "your friends rated this" on scans (#738). */
  const [friendCircle] = useState(() => createFriendCircle({ fetchFriendships, fetchFriendsTriedWines }))
  const { names: friendNameById, wines: friendRatedWines, gone: goneFriends } = useSyncExternalStore(friendCircle.subscribe, friendCircle.current)
  // Before any effect starts a read for this account.
  useLayoutEffect(() => friendCircle.open(cloudUser?.id ?? null), [friendCircle, cloudUser?.id])
  const [friendsRequestedTab, setFriendsRequestedTab] = useState<'feed' | 'manage' | null>(null)
  /** Bumped when a friend request is answered outside the Friends tab. */
  const [friendsRefreshToken, setFriendsRefreshToken] = useState(0)
  // Guest accounts: why the save sheet is open, or null when it is closed.
  const [saveAccountReason, setSaveAccountReason] = useState<string | null>(null)
  const [guestNudgeTick, setGuestNudgeTick] = useState(0)
  const wasGuestRef = useRef<{ id: string } | null>(null)
  const [badgeToastItems, setBadgeToastItems] = useState<MilestoneToastItem[]>([])
  const [xpToastItems, setXpToastItems] = useState<XpFeedbackToastItem[]>([])
  const [completedJourneys, setCompletedJourneys] = useState<Set<string>>(() =>
    loadCompletedJourneysLocal(),
  )
  /** Sends what a cellar change earned, once the wines on their way are in the account (#395). */
  const [progressUpload] = useState(() =>
    createProgressUpload(
      (userId) =>
        accountOnlineRef.current &&
        !flushingOutboxRef.current.has(userId) &&
        ![...directSendsRef.current].some((key) => key.startsWith(`${userId}:`)),
    ),
  )
  useLayoutEffect(() => progressUpload.open(cloudUser?.id ?? null), [progressUpload, cloudUser?.id])
  const badgeHydratedRef = useRef(false)
  const badgeFriendCountRef = useRef(0)
  const earnedBadgeTiersRef = useRef<BadgeTierSnapshot | null>(null)
  const completedJourneysRef = useRef<Set<string>>(completedJourneys)
  const progressSyncedRef = useRef(false)
  const [progressSynced, setProgressSynced] = useState(false)
  const badgeCellarBaselineRef = useRef<Wine[] | null>(null)
  const xpFeedbackReadyRef = useRef(false)
  const pendingXpRef = useRef<{ previous: BadgeInput; next: BadgeInput } | null>(null)
  const winesRef = useRef(wines)
  /** Who is signed in now, for saves that finish after an account switch. */
  const accountRef = useRef(cloudUser?.id)
  accountRef.current = cloudUser?.id
  /** Newly tried wines the server hasn't answered for, each with its version from before (#525). */
  const awaitingRef = useRef(new Map<string, Wine | undefined>())
  const importInputRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLElement>(null)

  // The passport is a page of its own, pushed from Profile.
  const [passportOpen, setPassportOpen] = useState(false)
  const passportPushed = view === 'profile' && passportOpen

  const headerPageTitle = useMemo(() => {
    if (view === 'friends' && friendView) return `${possessive(friendView.name)} cellar`
    if (view === 'more' && profileSettingsSection !== 'menu') {
      return SETTINGS_SECTION_TITLES[profileSettingsSection]
    }
    if (passportPushed) return 'Passport'
    return VIEW_PAGE_TITLES[view]
  }, [view, friendView, profileSettingsSection, passportPushed])

  // A settings page is pushed from More: Back and its title share the nav bar, as in iOS.
  const settingsPushed = view === 'more' && profileSettingsSection !== 'menu'

  // Push and back motion for pages one level deep: a settings page, a
  // friend's cellar (DESIGN.md, Navigation). Tab switches stay instant.
  const headerTitleRef = useRef<HTMLHeadingElement>(null)
  const navMotionRef = useRef<{ kind: 'push' } | { kind: 'pop'; out: Animation | null } | null>(null)
  const navPageKey = `${view}:${view === 'more' ? profileSettingsSection : ''}:${view === 'friends' ? (friendView?.id ?? '') : ''}:${passportPushed ? 'passport' : ''}`
  useLayoutEffect(() => {
    const motion = navMotionRef.current
    navMotionRef.current = null
    if (!motion) return
    if (motion.kind === 'push') playPushIn(contentRef.current)
    else playPopIn(contentRef.current, motion.out)
    playTitleIn(headerTitleRef.current, motion.kind)
  }, [navPageKey])

  function pushPage(go: () => void) {
    if (startPageTransition('push', () => flushSync(go))) return
    navMotionRef.current = { kind: 'push' }
    go()
  }

  const popLock = useRef(false)
  async function popPage(go: () => void) {
    noteLeaving()
    if (popLock.current) return
    if (startPageTransition('pop', () => flushSync(go))) return
    popLock.current = true
    try {
      const out = await playPopOut(contentRef.current)
      navMotionRef.current = { kind: 'pop', out }
      go()
    } finally {
      popLock.current = false
    }
  }

  // Edit profile opened from the card that asks for a name: Back returns to where the card was.
  const [heldNameEdit, setNameEdit] = useState<{ accountId: string | null; from: View; tab: NativeTabId; scrollTop: number } | null>(null)
  // It ends with the sign-in it began in: nobody else who signs in on this phone gets it.
  const nameEdit = heldNameEdit?.accountId === accountId ? heldNameEdit : null
  useEffect(() => {
    if (view !== 'more' || profileSettingsSection !== 'profile' || !nameEdit) setNameEdit(null)
  }, [view, profileSettingsSection, nameEdit])

  function leaveNameEdit({ from, tab, scrollTop }: NonNullable<typeof nameEdit>) {
    void popPage(() => {
      tabScrollRef.current[from] = scrollTop
      restoreTabScrollRef.current = from
      // Profile isn't a tab, so the tab bar goes back to the one it showed.
      lastNativeTabRef.current = tab
      if (from === 'profile') void selectNativeTab(tab)
      setProfileSettingsSection('menu')
      setView(from)
    })
  }

  function openPassport() {
    tabScrollRef.current.profile = contentRef.current?.scrollTop ?? 0
    pushPage(() => setPassportOpen(true))
  }
  function leavePassport() {
    void popPage(() => {
      restoreTabScrollRef.current = 'profile'
      setPassportOpen(false)
    })
  }

  // A pushed page puts Back in the nav bar's left slot, in place of the avatar.
  const friendPushed = view === 'friends' && Boolean(cloudUser && friendView)
  const navBack = settingsPushed && nameEdit
    ? { label: VIEW_PAGE_TITLES[nameEdit.from], onClick: () => leaveNameEdit(nameEdit) }
    : settingsPushed
    ? {
        label: 'More',
        // Clear the "See plans" highlight too, or AccountPanel pushes Subscription straight back.
        onClick: () => {
          setAccountHighlight(false)
          changeSettingsSection('menu')
        },
      }
    : friendPushed
      ? { label: 'Friends', onClick: () => void popPage(() => setFriendView(null)) }
      : passportPushed
        ? { label: 'Profile', onClick: leavePassport }
        : null

  const changeSettingsSection = (section: AccountSettingsSection) => {
    if (section === profileSettingsSection) return
    if (section === 'menu') void popPage(() => setProfileSettingsSection('menu'))
    else pushPage(() => setProfileSettingsSection(section))
  }

  /**
   * A tab tap. Another tab: remember this one's scroll and switch. The tab
   * you're on: go back to its first page, or scroll to the top if already there.
   */
  function selectTab(id: NativeTabId) {
    const el = contentRef.current
    if (id === view) {
      if (id === 'friends' && friendView) {
        void popPage(() => setFriendView(null))
      } else if (id === 'more' && profileSettingsSection !== 'menu') {
        changeSettingsSection('menu')
        setAccountHighlight(false)
      } else if (el && el.scrollTop > 0) {
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        el.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
      }
      return
    }
    const onFirstPage =
      !(view === 'friends' && friendView) && !(view === 'more' && profileSettingsSection !== 'menu')
    if (el && onFirstPage) tabScrollRef.current[view] = el.scrollTop
    restoreTabScrollRef.current = id
    setFriendView(null)
    if (id === 'more') {
      setProfileSettingsSection('menu')
      setAccountHighlight(false)
    }
    setView(id)
  }
  /** A tap on the tab bar: open sheets come first (DESIGN.md, Navigation; #657). */
  function tapTab(id: NativeTabId) {
    handleTabTap({
      isCurrent: () => viewRef.current === id,
      go: () => selectTabRef.current(id),
      stay: () => void selectNativeTab(lastNativeTabRef.current),
    })
  }
  const viewRef = useRef(view)
  viewRef.current = view
  const selectTabRef = useRef(selectTab)
  selectTabRef.current = selectTab
  const tapTabRef = useRef(tapTab)
  tapTabRef.current = tapTab

  const signInNames = cloudUser?.user_metadata
  const headerProfileLabel = cloudUser
    ? headerName(profile, (signInNames?.display_name ?? signInNames?.full_name ?? signInNames?.name) as string | undefined)
    : 'You'
  const socialViewer = { id: profile?.id ?? cloudUser?.id, name: headerProfileLabel, avatarUrl: profile?.avatarUrl }

  // Each tab keeps its place, as in iOS: switching tabs puts the list back
  // where it was. A pushed page (settings, a friend's cellar) opens at its top.
  const tabScrollRef = useRef<Partial<Record<View, number>>>({})
  const restoreTabScrollRef = useRef<View | null>(null)
  useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    const restoring = restoreTabScrollRef.current === view
    restoreTabScrollRef.current = null
    const saved = restoring ? (tabScrollRef.current[view] ?? 0) : 0
    el.scrollTop = saved
    if (saved > 0) {
      // A lazy tab may not be tall enough yet on the first frame.
      requestAnimationFrame(() => {
        if (el.scrollTop < saved) el.scrollTop = saved
      })
    }
  }, [view, friendView, profileSettingsSection, passportPushed])

  const lastNativeTabRef = useRef<NativeTabId>(view === 'profile' ? 'cellar' : view)
  if (view !== 'profile') lastNativeTabRef.current = view

  const mainAppShell =
    !authLoading && (offlineMode || !configured || Boolean(user))
  const authGateScreen = configured && !offlineMode && (!user || passwordPending)

  // Right after signing in, `profileLoaded` and `profile` still speak for whoever was here before.
  const ownProfile = accountId !== null && profile?.id === accountId ? profile : null
  const unlinked = isUnlinked({ accountId, refused: proRefused, pro, profile: ownProfile })
  /** Every unsent change waits for the purchase to be linked, and nothing else. */
  const unsentForPro = unlinked && unsentShown > 0 && unsentChanges.forPro === unsentShown
  const adsAllowed = adsEnabledForAccount({
    signedIn: Boolean(cloudUser),
    planRead:
      accountId !== null &&
      ((profileLoaded && ownProfile !== null && planReadFor === accountId) || freeUnlessStore === accountId),
    profileIsPro: Boolean(ownProfile?.isPro),
    localPro: pro,
  })

  // Too old to keep working (UpdateGate): the native tab bar and the ad sit above the web page, so they go too.
  const updateRequired = useUpdateRequired()

  useEffect(() => onLaunchComplete(() => setLaunchComplete(true)), [])

  useEffect(() => {
    if (!isNativeIosTabBar()) return
    setNativeTabBarSelectHandler((id) => {
      if (guideOpenRef.current) return
      tapTabRef.current(id)
    })
    return () => setNativeTabBarSelectHandler(null)
  }, [])

  useEffect(() => {
    if (!isNativeIosTabBar() || authLoading || !launchComplete) return
    if (!mainAppShell || authGateScreen || updateRequired) {
      void hideNativeTabBar()
      return
    }
    void syncNativeTabBar({
      signedIn: Boolean(cloudUser),
      pro,
      selected: lastNativeTabRef.current,
    })
  }, [authLoading, launchComplete, mainAppShell, authGateScreen, updateRequired, cloudUser, pro])

  useEffect(() => {
    if (view !== 'profile') void selectNativeTab(view)
    if (isNativeApp()) {
      window.setTimeout(() => {
        void refreshBannerMargin(true)
      }, 400)
    }
  }, [view])

  useEffect(() => {
    if (
      !isNativeApp() ||
      !launchComplete ||
      !mainAppShell ||
      authGateScreen ||
      updateRequired ||
      !adsAllowed
    ) {
      if (isNativeApp() && adsDebugProbeEnabled()) {
        setBannerAdDebug(
          'gated',
          !launchComplete
            ? 'launch sequence'
            : updateRequired
              ? 'update required'
              : authGateScreen
                ? 'sign-in required'
                : !mainAppShell
                  ? 'app loading'
                  : 'subscriber gate',
        )
      }
      void stopBannerAds()
      return
    }
    void startBannerAds()
    // Intentionally no cleanup — profileLoaded used to stop+restart and detach listeners mid-request.
  }, [launchComplete, mainAppShell, authGateScreen, updateRequired, adsAllowed])

  const cellarProgressReady =
    cellarReady && (!cloudUser || profileLoaded) && friendCountLoaded

  const badgeReady = cellarProgressReady && progressSynced

  const referralCountRef = useRef(0)

  /** The cellar as it counts for badges and points: what still awaits the server isn't in it yet. */
  const asSettled = useCallback((cellarWines: Wine[]): Wine[] => {
    const awaiting = awaitingRef.current
    if (awaiting.size === 0) return cellarWines
    return cellarWines.flatMap((wine) => {
      if (!awaiting.has(wine.id)) return [wine]
      const before = awaiting.get(wine.id)
      return before ? [before] : []
    })
  }, [])

  const buildBadgeInput = useCallback(
    (cellarWines: Wine[], friends: number): BadgeInput => ({
      wines: cellarWines,
      friendCount: friends,
      completedJourneys: completedJourneysRef.current,
      referralCount: referralCountRef.current,
    }),
    [],
  )

  const ensureBadgeHydrated = useCallback(
    (options?: { seedIfMissing?: boolean }) => {
      if (badgeHydratedRef.current) return
      earnedBadgeTiersRef.current = hydrateEarnedBadgeTiers(
        buildBadgeInput(winesRef.current, badgeFriendCountRef.current),
        options,
      )
      badgeHydratedRef.current = true
    },
    [buildBadgeInput],
  )

  useEffect(() => {
    if (!isNativeApp()) return
    if (!configured || !authLoading) {
      void hideNativeSplashOnce()
    }
  }, [configured, authLoading])

  useEffect(() => {
    winesRef.current = wines
  }, [wines])

  useEffect(() => {
    completedJourneysRef.current = completedJourneys
  }, [completedJourneys])

  const rankingPreference = resolveRankingPreference(profile?.rankingPreference)

  const cellarTried = useMemo(() => triedWines(wines), [wines])
  // A menu scan outlives the Add tab, but not its account (#695). It scores and refuses by what is true when it ends.
  useLayoutEffect(() => keepMenuScan(accountId, { wines: cellarTried, rankingPreference, tastePrior, cellar: cellarSource }, pro))
  const cellarWishlist = useMemo(() => wishlistWines(wines), [wines])

  const pushBadgeUnlocks = useCallback((unlocks: BadgeUnlock[]) => {
    if (unlocks.length === 0) return
    setBadgeToastItems((prev) => [...prev, ...createBadgeToastItems(unlocks)])
  }, [])

  const pushJourneyCompletions = useCallback(
    (journeyIds: ReturnType<typeof detectNewJourneyCompletions>) => {
      if (journeyIds.length === 0) return
      setBadgeToastItems((prev) => [...prev, ...createJourneyToastItems(journeyIds)])
    },
    [],
  )

  const dismissBadgeToast = useCallback((toastId: string) => {
    setBadgeToastItems((prev) => prev.filter((item) => item.toastId !== toastId))
  }, [])

  const dismissXpToast = useCallback((toastId: string) => {
    setXpToastItems((prev) => prev.filter((item) => item.toastId !== toastId))
  }, [])

  // Screenshot builds only: a deep link, or the launch screen, opens one screen
  // for the simulator to capture (see src/lib/screenshotMode.ts). Release
  // builds skip this.
  useEffect(() => {
    if (!SCREENSHOT_MODE || !loadScreenshotEvidence || !loadSampleScreens) return
    const samples = loadSampleScreens()
    const evidence = loadScreenshotEvidence()
    // As early as possible, so a script can tell the start logic ran at all.
    console.log('DECANTI_SCREEN boot')
    const timers: number[] = []
    const onScreen = (event: Event) => {
      const screen = (event as CustomEvent<ScreenshotScreen>).detail
      const cores = ocrCoresFor(screen)
      setOcrCheck(cores ? { cores, run: Date.now() } : null)
      const opened = () => void evidence.then((m) => {
        void m.logTextSize()
        void m.logEvidence(`${SCREENSHOT_OPENED_TAG}${screen}`)
        void samples.then((s) => s.watchEvidence())
      })
      setFormOpen(false)
      setYearRecapOpen(false)
      setBadgeToastItems([])
      setXpToastItems([])
      setFriendView(null)
      setView('cellar')
      setCellarSegment('tried')
      setPaywallSource(null)
      setTopShare(null)
      setRankReveal(null)
      // The screens with sample data say so themselves, once they are really showing.
      void samples.then(async (m) => {
        if (!m.isSampleScreen(screen)) timers.push(window.setTimeout(opened, 300)) // Once React has drawn it.
        else if (await m.openSampleScreen(screen, {
          setView, setPlan, setPaywallSource, setTopShare, setRankReveal, setRankingSetupOpen, setTasteQuiz, openMenuWishlistDraft,
        })) opened()
      })
      if (screen === 'add') {
        setFormMode('tried')
        setEditing(null)
        setFormCreate(true)
        setFormOpen(true)
      } else if (screen === 'recap') {
        setYearRecapOpen(true)
      } else if (screen === 'toasts') {
        setBadgeToastItems([
          ...createBadgeToastItems([
            { id: 'first_pour', title: 'First Pour', description: '', icon: '🍷', tier: 'platinum', previousTier: 'gold' },
            { id: 'explorer', title: 'Globetrotter', description: '', icon: '🌍', tier: 'bronze', previousTier: 'locked' },
          ]),
        ])
        setXpToastItems([createLevelUpToast(8, 'Enthusiast', 60, 35)])
      }
    }
    window.addEventListener(SCREENSHOT_EVENT, onScreen)
    // No deep link needed: open the launch screen once the cellar has drawn.
    void evidence
      .then((m) => m.readStartScreen())
      .then((screen) => {
        console.log(`DECANTI_SCREEN start=${screen ?? 'none'}`)
        if (!screen) return
        timers.push(window.setTimeout(() => window.dispatchEvent(new CustomEvent(SCREENSHOT_EVENT, { detail: screen })), 1500))
      })
    return () => {
      window.removeEventListener(SCREENSHOT_EVENT, onScreen)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [])

  const pushXpFeedback = useCallback(
    (previous: BadgeInput, next: BadgeInput) => {
      if (!xpFeedbackReadyRef.current) return
      const delta = computePlayerXpDelta(
        { ...previous, wines: asSettled(previous.wines) },
        { ...next, wines: asSettled(next.wines) },
      )
      if (delta.gained <= 0) return
      const items: XpFeedbackToastItem[] = []
      if (delta.leveledUp) {
        items.push(createLevelUpToast(delta.newLevel, delta.newTitle, delta.gained, delta.newPercent))
      } else {
        items.push(createXpGainToast(delta.gained, delta.previousPercent, delta.newPercent))
      }
      setXpToastItems((prev) => [...prev, ...items])
    },
    [asSettled],
  )

  const applyBadgeProgressChange = useCallback(
    (previousAll: BadgeInput, nextAll: BadgeInput) => {
      // Else another change would mark a waiting wine's badges earned, unannounced.
      const previous = { ...previousAll, wines: asSettled(previousAll.wines) }
      const next = { ...nextAll, wines: asSettled(nextAll.wines) }
      const earned =
        earnedBadgeTiersRef.current ??
        (cloudUser ? lockedBadgeSnapshot() : loadEarnedBadgeTiers() ?? lockedBadgeSnapshot())
      const catchUpAfterReset = consumeCatchUpTestingFlag()

      const newJourneys = detectNewJourneyCompletions(next.wines, completedJourneysRef.current)
      const newJourneyIds = newJourneys.map((journey) => journey.id)
      if (newJourneyIds.length > 0) {
        const nextCompleted = new Set(completedJourneysRef.current)
        for (const id of newJourneyIds) {
          nextCompleted.add(id)
        }
        completedJourneysRef.current = nextCompleted
        saveCompletedJourneysLocal(nextCompleted)
        setCompletedJourneys(nextCompleted)
        pushJourneyCompletions(newJourneys)
        const askJourneyReview = () =>
          void maybeRequestStoreReview({
            ratedCount: triedCount(next.wines),
            journeyCompleted: true,
          })
        window.setTimeout(() => {
          if (topShareRef.current) return
          if (pendingReviewRef.current) {
            pendingReviewRef.current = askJourneyReview
            return
          }
          askJourneyReview()
        }, 900)
      }

      const nextWithJourneys: BadgeInput = {
        ...next,
        completedJourneys: completedJourneysRef.current,
      }
      const { unlocks, earned: nextEarned } = evaluateBadgeProgressChange(
        earned,
        previous,
        nextWithJourneys,
        { catchUpAfterReset },
      )
      earnedBadgeTiersRef.current = nextEarned
      saveEarnedBadgeTiers(nextEarned)
      badgeFriendCountRef.current = next.friendCount
      pushBadgeUnlocks(unlocks)
      if (cloudUser) progressUpload.add(cloudUser.id, nextEarned, newJourneyIds, unlocks)
    },
    [asSettled, cloudUser, pushBadgeUnlocks, pushJourneyCompletions, progressUpload],
  )

  const applyBadgeProgressChangeRef = useRef(applyBadgeProgressChange)
  applyBadgeProgressChangeRef.current = applyBadgeProgressChange

  const handleFriendshipsChanged = useCallback(
    (count: number, read: FriendsRead, rows: Friendship[]) => {
      // Out of date, or another account's.
      if (!friendCircle.takeList(read, rows)) return
      setFriendCount(count)
      if (!badgeReady) return

      const previousCount = badgeFriendCountRef.current
      if (count <= previousCount) return

      ensureBadgeHydrated({ seedIfMissing: false })
      const previousInput = buildBadgeInput(winesRef.current, previousCount)
      const nextInput = buildBadgeInput(winesRef.current, count)
      applyBadgeProgressChange(previousInput, nextInput)
      pushXpFeedback(previousInput, nextInput)
    },
    [applyBadgeProgressChange, badgeReady, buildBadgeInput, ensureBadgeHydrated, friendCircle, pushXpFeedback],
  )

  useEffect(() => {
    if (!badgeReady) return
    const count = profile?.qualifiedReferralCount ?? 0
    if (count === referralCountRef.current) return
    ensureBadgeHydrated({ seedIfMissing: false })
    const previousInput = buildBadgeInput(winesRef.current, badgeFriendCountRef.current)
    referralCountRef.current = count
    const nextInput = buildBadgeInput(winesRef.current, badgeFriendCountRef.current)
    applyBadgeProgressChange(previousInput, nextInput)
    pushXpFeedback(previousInput, nextInput)
  }, [
    applyBadgeProgressChange,
    badgeReady,
    buildBadgeInput,
    ensureBadgeHydrated,
    profile?.qualifiedReferralCount,
    pushXpFeedback,
  ])

  function openProfile() {
    setPassportOpen(false)
    setFriendView(null)
    setView('profile')
  }

  /** Shows Pro and records which limit or feature led there. */
  function openPaywall(source: PaywallSource) {
    notePaywallSource(source)
    track({ name: 'paywall_viewed', props: { source } })
    if (source === 'cellar_full' || source === 'wishlist_full') {
      track({
        name: 'free_limit_reached',
        props: { kind: source === 'cellar_full' ? 'cellar' : 'wishlist' },
      })
    }
    if (!configured) {
      // No backend on this build: the settings page explains how to subscribe.
      goToAccount(true)
      return
    }
    setPaywallSource(source)
  }

  /** When the account was last found to be settled, on the clock of `performance.now()`. */
  const refusalEndedAtRef = useRef(-Infinity)

  /**
   * The server refused something sent at `sentAt` for want of Pro. That is news only while
   * the screen says Pro, and not when the account has been linked since it was sent.
   */
  function noteProRefused(userId: string, sentAt: number) {
    if (accountRef.current !== userId || !proRef.current || sentAt < refusalEndedAtRef.current) return
    setProRefused((current) => (current?.userId === userId ? current : { userId, bought: false }))
  }

  function endProRefused(userId: string) {
    if (accountRef.current === userId) refusalEndedAtRef.current = performance.now()
    endWaiting(userId)
    setProRefused((current) => (current?.userId === userId ? null : current))
  }

  /** Counts the link checks: an older one's "no subscription" is out of date once a newer has begun. */
  const linkChecksRef = useRef(0)
  const linkRunRef = useRef<{ userId: string; result: Promise<ProLink> } | null>(null)
  const linkAskedAtRef = useRef<number | null>(null)

  /**
   * Asks the store, then the server, about a purchase the server has missed (#603), as
   * the launch does. Never buys or restores. One at a time; without an answer in
   * `LINK_WAIT_MS` it has failed, though a late answer still counts.
   */
  function linkPro(): Promise<ProLink> {
    const userId = accountRef.current
    if (!userId) return Promise.resolve('failed')
    if (linkRunRef.current?.userId === userId) return linkRunRef.current.result
    linkAskedAtRef.current = Date.now()
    const result: Promise<ProLink> = withTimeLimit(LINK_WAIT_MS, () => checkProLink(userId))
      .catch((e: unknown): ProLink => {
        console.warn("Couldn't link Pro to the account", e)
        return 'failed'
      })
      .finally(() => {
        if (linkRunRef.current?.result === result) linkRunRef.current = null
      })
    linkRunRef.current = { userId, result }
    return result
  }
  const linkProRef = useRef(linkPro)
  linkProRef.current = linkPro
  const unlinkedRef = useRef(unlinked)
  unlinkedRef.current = unlinked

  async function checkProLink(userId: string): Promise<ProLink> {
    const check = ++linkChecksRef.current
    const asked = profileOrder.start()
    const store = await askStoreForPro(userId)
    if (accountRef.current !== userId || store === 'unknown') return 'failed'
    if (store === 'unconfirmed') {
      // Still subscribed: a read that says free doesn't take Pro away, as after the launch check.
      profileOrder.storeSaysPro(userId, asked)
      return 'failed'
    }
    if (store === 'inactive') {
      if (check !== linkChecksRef.current || !profileOrder.storeSaysFree(userId, asked)) return 'failed'
    }
    const ticket = profileOrder.start()
    const read = await fetchMyProfile().catch(() => null)
    if (accountRef.current !== userId) return 'failed'
    if (store === 'inactive') {
      // The server has already said free. A code or an invite it knows of still counts.
      const held = read ?? (ownProfile && { ...ownProfile, isPro: false })
      if (!held || !applyProfile(userId, held, read ? ticket : asked, { planOnly: !read, built: !read, launch: true })) return 'failed'
      endProRefused(userId)
      return planFromProfile(held) === 'pro' ? 'linked' : 'free'
    }
    if (read && !read.isPro) {
      // The server took the purchase, yet the profile doesn't have it: not linked, and still a member.
      profileOrder.storeSaysPro(userId, asked)
      return 'failed'
    }
    if (read) applyProfile(userId, read, ticket, { launch: true })
    else saveUnlockedPro(userId)
    endProRefused(userId)
    // What the server refused meanwhile goes now.
    void sendQueueAgain(userId)
    void uploadHeldBackWines()
    return 'linked'
  }

  async function handleProUnlocked(opts?: ProUnlock) {
    // Reads already on their way may still say free.
    if (accountId) profileOrder.unlocked(accountId, opts?.fromNativeIap)
    // Saved first: the reload below can fail, and Pro is already theirs.
    saveUnlockedPro(accountId)
    setPlan({ accountId, pro: true })
    if (accountId && opts?.syncNote) setProRefused({ userId: accountId, bought: true })
    else if (accountId) endProRefused(accountId)
    setProfile((current) => current && { ...current, isPro: true })
    if (accountId) {
      try {
        const ticket = profileOrder.start()
        const p = await fetchMyProfile()
        if (p) applyProfile(accountId, p, ticket)
      } catch (e) {
        console.warn("Couldn't reload the profile after Pro was unlocked", e)
      }
    }
    void uploadHeldBackWines()
  }

  /**
   * Shows a profile that was read or saved, and applies what it says about Pro.
   * `ticket` is a read's place in line (`createProfileOrder`); a save has none.
   * `planOnly` keeps the rest of a profile already on screen, which may be newer.
   * `built`: the app made the answer itself, from the store check, so no read said it.
   * `launch`: the launch load's own answer.
   * False when the answer is for another account or out of date, or has to wait for the store.
   */
  function applyProfile(
    userId: string,
    p: UserProfile,
    ticket?: number,
    { planOnly = false, built = false, launch = false } = {},
  ): boolean {
    if (accountRef.current !== userId || p.id !== userId) return false
    // The launch load hasn't yet found out whether the store backs a saved Pro plan
    // (#525): it is still on its way, or it failed. It reads the profile again after
    // asking, so only an edit is shown now.
    const load = profileLoadRef.current?.userId === userId ? profileLoadRef.current.state : null
    if (
      !launch &&
      isStoreBillingConfigured() &&
      (load === 'loading' || load === 'failed') &&
      planFromProfile(p) === 'free' &&
      loadSavedPro(userId, false)
    ) {
      if (ticket === undefined) setProfile({ ...p, isPro: true })
      else profileOrder.heardFree(userId, ticket)
      // A failed load asked nothing: run it again.
      if (load === 'failed') retryProfile()
      return false
    }
    if (ticket !== undefined) {
      if (!profileOrder.take(userId, ticket, planFromProfile(p) === 'pro')) return false
      if (profileLoadRef.current?.userId === userId) profileLoadRef.current = { userId, state: 'loaded' }
    }
    if (p.isPro !== undefined && p.proUntil !== undefined) setPlanReadFor(userId)
    if (p.isPro && !built) endProRefused(userId)
    // The store's answer stands while the server catches up.
    const shown = profileOrder.answer(userId, p, !built)
    setProfile((current) =>
      planOnly && current?.id === userId ? { ...current, isPro: shown.isPro, proUntil: shown.proUntil } : shown,
    )
    if (shown === p) setPlan({ accountId: userId, pro: applyProfilePlan(userId, p) })
    else {
      saveUnlockedPro(userId, shown)
      setPlan({ accountId: userId, pro: true })
    }
    return true
  }

  /** The profile couldn't be read: starts the saved plan's 7 days, or ends the plan once they are over, and then says so. */
  function noteUnconfirmed(userId: string): boolean {
    const newOpen = unconfirmedOpenRef.current !== userId
    unconfirmedOpenRef.current = userId
    const ended = noteUnconfirmedOpen(userId, newOpen)
    if (ended) setPlan({ accountId: userId, pro: false })
    return ended
  }

  /** A launch load ended. Without an answer (`unread`), any profile already held for the account stays. */
  function settleProfileLoad(userId: string, unread: boolean) {
    if (profileLoadRef.current?.state !== 'loaded') {
      profileLoadRef.current = { userId, state: 'failed' }
      if (unread) noteUnconfirmed(userId)
    }
    nameRetryUnansweredRef.current = null
    setProfileRead({ userId, reading: false, failed: unread })
    setProfile((current) => (current?.id === userId ? current : null))
  }

  /** Reads the profile again. Keeps the one on screen when that fails. */
  async function refreshProfile() {
    if (!accountId || !accountOnlineRef.current) return
    try {
      const ticket = profileOrder.start()
      const p = await fetchMyProfile()
      if (p) applyProfile(accountId, p, ticket)
    } catch (e) {
      console.warn("Couldn't reload the profile", e)
    }
  }

  /** The profile as an edit returned it. That can leave out the invite end date, so ask again. */
  function handleProfileSaved(p: UserProfile) {
    applyProfile(p.id, p)
    if (planFromProfile(p) === 'unknown') void refreshProfile()
  }

  /** Loads the profile again unless it already came. Starts over when a load is still waiting. */
  function retryProfile() {
    if (profileLoadRef.current && profileLoadRef.current.state !== 'loaded') setProfileRetry((n) => n + 1)
  }

  /** Whose tap on Try again, by the name, is still being shown. */
  const [nameRetryFor, setNameRetryFor] = useState<string | null>(null)
  /** Whose Try again no read has answered yet, so it can't stay on "Trying…" for good. */
  const nameRetryUnansweredRef = useRef<string | null>(null)
  function retryName() {
    const userId = accountId
    if (!userId) return
    // Long enough to see that the tap did something, when the answer comes at once.
    setNameRetryFor(userId)
    nameRetryUnansweredRef.current = userId
    window.setTimeout(() => setNameRetryFor((current) => (current === userId ? null : current)), TRYING_MS)
    retryProfile()
  }

  /**
   * "Bring", "Add" and "Go Pro, bring all" on the offer. A free account takes what it has room for
   * now, and the rest waits for Pro (#897). No wine leaves the offer until it is in the cellar or held.
   */
  async function bringOfferedWines(offer: WineOffer, goPro: boolean) {
    if (!cloudUser) return
    if (offer.fromGuest) acceptGuestCarryOver(cloudUser.id, offer.wines)
    const failed = (how: WineOffer['failed']) => {
      if (offer.fromGuest && how === 'refused' && offer.failed !== 'unanswered') acceptGuestCarryOver(cloudUser.id, offer.wines, true)
      setUploadOffer((open) => open && { ...open, failed: open.failed === 'unanswered' ? open.failed : how })
    }
    if (refuseWithoutConnection()) return failed('refused')
    const userId = cloudUser.id
    const offered = offer.wines
    const saidWaiting = pro ? null : splitOffer(offered, wines).waits.length
    setUploadBusy(true)
    let waits: HeldWine[] = []
    let rate: Rating[] = []
    let sent = false
    let someIn = false
    try {
      let uploaded: Wine[] = []
      let cellar: readonly CellarWine[] = []
      let asPro = pro
      for (let retried = false; ; retried = true) {
        let fits = offered
        rate = []
        // Pro takes them all, but a picked score still goes onto the account's unrated copy (#939).
        if (!asPro || offered.some((wine) => wine.fromFile && !isUnrated(wine))) {
          // Asked now: another phone may have added or removed some since this one loaded the cellar.
          cellar = applyOutbox((await fetchCellarWines(userId)) as Wine[], loadOutbox(userId))
          const split = splitOffer(offered, cellar)
          rate = split.rate
          if (!asPro) ({ fits, waits } = split)
          else [fits, waits] = [offered.filter((wine) => !split.rate.some((each) => each.held === wine)), []]
        }
        if (accountRef.current !== userId) return
        const sentAt = performance.now()
        sent = true
        try {
          uploaded = await bulkUpsertWines(userId, fits.map(plainWine))
          break
        } catch (error) {
          if (retried || !isFreeCellarFullError(error)) throw error
          noteProRefused(userId, sentAt)
          asPro = false
        }
      }
      // Keep anything already in the account (for example a wine logged while
      // the offer was open); the upload only adds or replaces its own ids.
      const uploadedIds = new Set(uploaded.map((wine) => wine.id))
      setWines((current) => [...current.filter((wine) => !uploadedIds.has(wine.id)), ...uploaded])
      someIn = uploaded.length > 0
      const scored = await scoreOnto(userId, rate)
      if (!scored) return
      // The account has wines this phone hasn't shown.
      const shown = new Set(winesRef.current.map((wine) => wine.id))
      if (cellar.some((wine) => !shown.has(wine.id))) retryCellar()
      const becamePro = !pro && proRef.current
      if (uploaded.length === 0 && waits.length > 0) {
        // Nothing went in: the offer is all there is of them until they are held.
        if (!holdWholeOffer(userId, offered, waits)) {
          failed('refused')
          if (goPro && !becamePro) {
            setUploadOffer((open) => ({ ...(open ?? offer), behindPro: true }))
            openPaywall(proSourceFor(waits))
          } else showError("Couldn't upload your wines. Please try again.")
          return
        }
      } else {
        // Hold back only the wines that did not go up, so a later Pro upload
        // never brings back a bottle the person has deleted since.
        // Saved on the device, not in memory: web checkout leaves the page.
        const kept = holdWines(userId, holdOffered(heldWines(userId), offered, offered.filter((wine) => !waits.includes(wine))))
        answerGuestCarryOver(userId, offered)
        // The copy that was offered took the room.
        if (!kept) holdWines(userId, heldWines(userId))
      }
      if (accountRef.current !== userId) return
      setUploadOffer(null)
      sendSoon()
      const said = scored.length > 0 ? [addedToast(0, scored.length)] : []
      if (!becamePro && saidWaiting !== null && waits.length > saidWaiting) said.push(uploaded.length > 0 ? othersWait(waits.length) : fullNow(waits.length))
      // The Pro sheet says why by itself, and a toast would cover its button.
      if (said.length > 0 && !goPro) showToast(said.join(' '))
      if (becamePro) return void uploadHeldBackWines()
      if (goPro) openPaywall(proSourceFor(waits))
    } catch (e) {
      // With no answer, or some of it sent, part of them may be in.
      if (accountRef.current === userId) failed(sent && (someIn || isUnanswered(e) || offered.length > UPSERT_BATCH) ? 'unanswered' : 'refused')
      showError(failureMessage("Couldn't upload your wines.", e), e)
    } finally {
      setUploadBusy(false)
    }
  }

  /** What the sheet counts: a free account isn't told about wines it has already, unless it has them all. */
  const offerTotal = (!pro && offerSplit && offerSplit.fits.length + offerSplit.waits.length) || (uploadOffer?.wines.length ?? 0)

  /** The limit that keeps these out of a free account. */
  function proSourceFor(waits: readonly HeldWine[]): PaywallSource {
    return waits.length > 0 && waits.every((wine) => wine.status === 'wishlist') ? 'wishlist_full' : 'cellar_full'
  }

  /** Holds `waits`, with nothing of the offer going in. False when the phone can't: then the guest's copy stays, to be offered again. */
  function holdWholeOffer(userId: string, offered: HeldWine[], waits: HeldWine[]): boolean {
    const held = holdOffered(heldWines(userId), offered, offered.filter((wine) => !waits.includes(wine)))
    if (held.length > MAX_IMPORT_WINES || !saveHeldBackWines(userId, held)) return false
    unkeptWinesRef.current.delete(userId)
    answerGuestCarryOver(userId, offered)
    return true
  }

  /** "Not now" or "Keep for later". `someWait`: the sheet said that some don't fit. */
  function dismissOffer(offer: WineOffer, someWait: boolean) {
    if (!cloudUser) return
    const { fits, waits, rate } = splitOffer(offer.wines, wines)
    /** What happens to them after a try that failed. Undefined: they are in, or on their way. */
    let next: Parameters<typeof notAdded>[2] | undefined
    // This device's own wines stay on it after "Not now". Where nothing fits, "Keep for later" promises Pro.
    if (someWait && (offer.fromGuest || fits.length === 0)) {
      // Held: also when Pro came while the sheet was closing. Not held: the next launch offers them again.
      if (holdWholeOffer(cloudUser.id, offer.wines, [...fits, ...waits, ...rate.map((each) => each.held)])) {
        if (proRef.current) void uploadHeldBackWines()
        else next = 'pro'
      } else if (offer.fromGuest) next = acceptGuestCarryOver(cloudUser.id, offer.wines, offer.failed !== 'unanswered') ? 'asked' : null
      else next = 'here'
    } else if (fits.length + waits.length + rate.length === 0) answerGuestCarryOver(cloudUser.id, offer.wines)
    else if (offer.fromGuest) next = declineGuestCarryOver(cloudUser.id, offer.wines) ? 'asked' : null
    else next = 'here'
    setUploadOffer(null)
    if (!offer.failed) return
    // The sheet has gone, and with it the button that "Please try again" was about (#946).
    if (next === undefined) dismissToast()
    else showToast(notAdded(offerTotal, offer.failed === 'unanswered', next), 'info', LONG_TOAST_MS)
  }

  /** Everything that waits for Pro, whether the phone could keep it or not. */
  function heldWines(userId: string): HeldWine[] {
    return unkeptWinesRef.current.get(userId) ?? loadHeldBackWines(userId) ?? []
  }

  /** False when the phone couldn't keep them all: then they wait only while the app is open. */
  function holdWines(userId: string, held: HeldWine[]): boolean {
    const kept = saveHeldBackWines(userId, held.slice(0, MAX_IMPORT_WINES)) && held.length <= MAX_IMPORT_WINES
    if (kept) unkeptWinesRef.current.delete(userId)
    else unkeptWinesRef.current.set(userId, held)
    return kept
  }

  /** The held wines didn't get in this time: they are tried again, and the import sheet that waits for them says so. */
  function noteHeldWaiting(userId: string) {
    heldWaitingRef.current = userId
    unsentChanges.othersWait()
    const count = heldWines(userId).length
    if (importArrivalRef.current) setImportArrival({ state: 'waiting', count, kept: !unkeptWinesRef.current.has(userId) })
  }

  /**
   * Sends what waits for Pro, except what the account's cellar has by now. One at a time, and never
   * beside an import that is being saved: that one calls this when it is through. `justImported`: what it added.
   */
  async function uploadHeldBackWines(justImported: Wine[] = []) {
    if (!cloudUser) return
    const userId = cloudUser.id
    if (heldUploadsRef.current.has(userId) || importsSavingRef.current.has(userId)) return
    if (accountRef.current !== userId || heldWines(userId).length === 0) return
    // Before the cellar has loaded, a reset of the account isn't known either. The load's end calls this again.
    if (!accountOnlineRef.current || cellarLoadingRef.current) return noteHeldWaiting(userId)
    const upload = sendHeldWines(userId, justImported)
    heldUploadsRef.current.set(userId, upload)
    await upload.finally(() => heldUploadsRef.current.delete(userId))
  }

  /**
   * Puts picked scores onto the cellar's unrated copies, queued as an edit is (#939). Throws when a wine can't be read,
   * is gone, or the phone can't queue it: then nothing is let go of. Returns the ones scored, or null after an account switch.
   */
  async function scoreOnto(userId: string, rate: Rating[]): Promise<Wine[] | null> {
    if (rate.length === 0) return []
    const before = winesRef.current
    const read = await fetchWinesById(userId, rate.map((each) => each.onto))
    if (accountRef.current !== userId) return null
    const scored = ratedOnto(rate, applyOutbox(asNow(read, before, winesRef.current), loadOutbox(userId)))
    if (!queueWhole(userId, scored)) throw new Error('No room to queue the scores')
    setWines((current) => current.map((wine) => scored.find((each) => each.id === wine.id) ?? wine))
    sendSoon()
    return scored
  }

  /** The held wines that are in the cellar now. */
  async function sendHeldWines(userId: string, justImported: Wine[]): Promise<HeldWine[]> {
    const sentAt = performance.now()
    // A second try of the same purchase doesn't take back what was just said.
    if (importArrivalRef.current?.state === 'asked') setImportArrival({ state: 'sending' })
    try {
      const loaded = cellarSourceRef.current === 'account'
      if (!loaded && (await withTimeLimit(SAVE_WAIT_MS, () => discardLocalProgressIfReset(userId)))) {
        // The account was reset, and these with it. The load clears the rest.
        unkeptWinesRef.current.delete(userId)
        if (accountRef.current !== userId) return []
        heldWaitingRef.current = null
        closeHistoryImport()
        retryCellar()
        return []
      }
      // Asked now: another phone may have added some since this one loaded the cellar.
      const cloud = await fetchCellarWines(userId)
      if (accountRef.current !== userId) return []
      const held = heldWines(userId)
      const cellar = applyOutbox(cloud as Wine[], loadOutbox(userId))
      const { missing, sent, already, rate } = compareHeld(held, cellar)
      // The cellar has these unrated: the scores that waited go onto them.
      const scored = await scoreOnto(userId, rate)
      if (!scored) return []
      // Queued, so let go of at once: another try must not count them as "there already".
      const before = scoredRef.current.get(userId) ?? { rated: [], already: 0 }
      const onto = { rated: [...before.rated, ...scored.map((wine) => wine.id)], already: before.already + rate.length - scored.length }
      scoredRef.current.set(userId, onto)
      if (rate.length > 0) holdWines(userId, heldWines(userId).filter((wine) => !rate.some((each) => each.held.id === wine.id)))
      const added = await withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) =>
        bulkUpsertWines(userId, missing.map(plainWine), undefined, { signal, waitAgain }),
      )
      const done = new Set(held.map((wine) => wine.id))
      holdWines(userId, heldWines(userId).filter((wine) => !done.has(wine.id)))
      if (accountRef.current !== userId) return held
      heldWaitingRef.current = null
      const arrived = [...sent, ...missing]
      for (const { source, count } of arrivedImports(arrived)) {
        track({ name: 'history_import_completed', props: { source, imported: count, held_back: 0, pro: true } })
      }
      scoredRef.current.delete(userId)
      const count = arrived.length
      const rated = onto.rated.length
      const unrated = [...justImported, ...missing, ...cellar.filter((wine) => sent.some((each) => each.id === wine.id))]
        .filter((wine) => isUnrated(wine) && !onto.rated.includes(wine.id)).length
      if (importArrivalRef.current) setImportArrival({ state: 'added', count: count + justImported.length, already: already.length + onto.already, rated, unrated })
      else if (count + rated > 0) showToast(addedToast(count, rated))
      const addedIds = new Set(added.map((wine) => wine.id))
      // Merge into the current cellar: wines logged since the first upload stay.
      setWines((current) => [...current.filter((wine) => !addedIds.has(wine.id)), ...added])
      // The account has wines this phone hasn't shown.
      const shown = new Set(winesRef.current.map((wine) => wine.id))
      if (!loaded || cellar.some((wine) => !shown.has(wine.id))) retryCellar()
      return held
    } catch (error) {
      // Kept on the device, and tried again with the queue of unsent changes.
      console.warn("Couldn't add the wines that waited for Pro", error)
      if (isFreeCellarFullError(error)) noteProRefused(userId, sentAt)
      if (accountRef.current === userId) noteHeldWaiting(userId)
      return []
    }
  }

  /** Another try, after the queue's: on reconnect, on return to the app, or by the queue's timer. */
  function sendHeldAgain() {
    if (!heldWaits()) return
    if (!unlinkedRef.current) void uploadHeldBackWines()
    // The server would refuse them. Once the purchase is linked, they are sent.
    else if (navigator.onLine !== false && mayCheckLink(linkAskedAtRef.current)) void linkPro()
  }

  // A guest's app gets the ticket its wines may travel with. Any account copies the photos that came
  // with wines from another one, once the cellar has settled (#947).
  useEffect(() => {
    if (!cloudUser || !accountOnline || !phoneOnline || cellarSource !== 'account' || cellarLoading) return
    const userId = cloudUser.id
    if (isGuest) void photoMover.askTicket(userId, wines)
    void photoMover.handIn(userId)
    const timer = window.setTimeout(() => void photoMover.tend(photoMoveFor(userId)), COPY_PHOTOS_AFTER_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id, accountOnline, phoneOnline, isGuest, cellarSource, cellarLoading, wines, uploadOffer])

  function photoMoveFor(userId: string): PhotoMove {
    return {
      userId,
      isOpen: () => accountRef.current === userId && accountOnlineRef.current && navigator.onLine !== false,
      wines: () => (accountRef.current === userId && cellarSourceRef.current === 'account' && !cellarLoadingRef.current ? winesRef.current : null),
      held: () => (heldUploadsRef.current.has(userId) || importsSavingRef.current.has(userId) ? null : heldWines(userId)),
      sending: () => flushingOutboxRef.current.has(userId) || directSendsRef.current.size > 0,
      busy: (wineId) => isQueued(userId, wineId) || isSentDirectly(userId, wineId) || noRoomRef.current.has(wineId),
      onMoved: (wineId, from, to) => {
        if (accountRef.current !== userId) return
        const change = (list: Wine[]) => list.map((wine) => (wine.id === wineId && wine.photos?.includes(from) ? { ...wine, photos: withPhotoMoved(wine.photos, from, to) } : wine))
        winesRef.current = change(winesRef.current)
        setWines(change)
      },
      onHeldMoved: (wineId, from, to) =>
        void holdWines(userId, heldWines(userId).map((wine) => (wine.id === wineId && wine.photos ? { ...wine, photos: withPhotoMoved(wine.photos, from, to) } : wine))),
    }
  }

  // Free AI scans are shared by label, menu and shelf scans; show the real count,
  // once the ones the app couldn't show have been asked for again (#957).
  useEffect(() => {
    if (!cloudUser || !accountOnline) return
    let current = true
    void settleScanReturns(cloudUser.id).then(() => {
      if (current && !pro) void refreshFreeScansLeft(cloudUser.id, isGuest)
    })
    return () => {
      current = false
    }
  }, [cloudUser, accountOnline, pro, isGuest])

  // A guest who saves the account keeps the same user id. Finish the parts
  // that waited for a real account: referral credit and the full free scans.
  useEffect(() => {
    if (!cloudUser) {
      wasGuestRef.current = null
      return
    }
    if (isGuest) {
      wasGuestRef.current = { id: cloudUser.id }
      return
    }
    const was = wasGuestRef.current
    wasGuestRef.current = null
    if (!was || was.id !== cloudUser.id) return
    setSaveAccountReason(null)
    clearGuestCarryOver(cloudUser.id)
    keepOfferFor(cloudUser.id)
    const providers = ((cloudUser.app_metadata?.providers as string[] | undefined) ?? []).filter(
      (provider) => provider !== 'anonymous',
    )
    track({ name: 'guest_saved', props: { method: providers[providers.length - 1] ?? 'email' } })
    void retryReferralQualification().catch(() => {})
    void refreshFreeScansLeft(cloudUser.id, false)
    void refreshProfile()
    showToast('Account saved. Your cellar is safe.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser, isGuest])

  // Closed on the code screen, perhaps while they were in Mail: back to it (#931). Once, for whoever this launch opens.
  const launchedRef = useRef(false)
  useEffect(() => {
    if (!cloudUser || launchedRef.current) return
    launchedRef.current = true
    if (isGuest && emailCode && !emailCode.closed) setSaveAccountReason(GUEST_CELLAR_REASON)
  }, [cloudUser, isGuest, emailCode])

  function openSaveAccount(reason: string) {
    if (refuseWithoutConnection()) return
    setSaveAccountReason(reason)
  }

  // Device wines held back on the free plan go up once the account is Pro,
  // including after the web checkout redirect reloads the page.
  useEffect(() => {
    if (!cloudUser || !accountOnline || !pro || cellarLoading || !profileLoaded) return
    void uploadHeldBackWines()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id, accountOnline, pro, cellarLoading, profileLoaded])

  function goToAccount(highlightSubscription = false) {
    setFriendView(null)
    setView('more')
    setProfileSettingsSection(highlightSubscription ? 'subscription' : 'menu')
    setAccountHighlight(highlightSubscription)
  }

  // Warm the Add tab and the wine form once the app is idle, so the first
  // tap on + does not wait for a download.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadScanHub()
      void loadWineForm()
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [])

  // Load profile for signed-in users, and again (`profileRetry`) after a load that failed.
  useEffect(() => {
    if (!cloudUser) {
      nameRetryUnansweredRef.current = null
      profileLoadRef.current = null
      launchCheckedRef.current = null
      setLaunchChecked(null)
      profileOrder.forgetStore()
      setProRefused(null)
      setProfile(null)
      setProfileRead(null)
      setFreeUnlessStore(null)
      setShownBeforeStore(null)
      setPlanReadFor(null)
      setProfileLoaded(true)
      return
    }
    const userId = cloudUser.id
    if (!accountOnline) {
      // Nothing is read before the account is back. Until then this open can't
      // confirm the plan, unless it already did.
      if (away && (profileLoadRef.current?.userId !== userId || profileLoadRef.current.state !== 'loaded')) {
        profileLoadRef.current = { userId, state: 'failed' }
        noteUnconfirmed(userId)
      }
      setProfile((current) => (current?.id === userId ? current : null))
      // The read made once it is back is a first one again: nothing to say while it runs.
      nameRetryUnansweredRef.current = null
      setProfileRead(null)
      setProfileLoaded(true)
      return
    }
    // A retry keeps the screen as it is.
    if (profileLoadRef.current?.userId !== userId) {
      nameRetryUnansweredRef.current = null
      setProfileLoaded(false)
      setPlanReadFor(null)
      launchCheckedRef.current = null
      setLaunchChecked(null)
      // Another account, or this one again: its own launch check says.
      setProRefused(null)
      linkAskedAtRef.current = null
    }
    profileLoadRef.current = { userId, state: 'loading' }
    setProfileRead((current) => startedRead(current, userId))
    launchRunningRef.current = true
    let cancelled = false
    /** The read the screen was given while the store was still being asked. */
    let early: UserProfile | null = null
    // A request that never answers (dead Wi-Fi) counts as unread too.
    const quiet = window.setTimeout(() => {
      if (profileLoadRef.current?.state !== 'loading' || !noteUnconfirmed(userId) || !early) return
      // Shown as Pro on the saved plan, which has just run out.
      setProfile((current) => (current?.id === userId ? { ...current, isPro: false } : current))
    }, PROFILE_QUIET_MS)
    // Only a tap on Try again is timed: a first load says nothing until it fails (#643).
    const retryWait =
      nameRetryUnansweredRef.current === userId
        ? window.setTimeout(() => setProfileRead((current) => unansweredRead(current, userId)), PROFILE_QUIET_MS)
        : undefined
    let storeWait: number | undefined
    let screenWait: number | undefined
    /** The answer already on screen, which the end of the load must not apply again: a name may have been saved since. */
    let shown: UserProfile | null = null
    /**
     * An answer that just came. Pro is used at once, even if the load has been
     * started over since (#475). Free waits for the end: the store may know better.
     */
    const hear = (answer: UserProfile, ticket: number, built = false) => {
      if (answer.id !== userId) return
      const plan = planFromProfile(answer)
      if (plan === 'free') {
        profileOrder.heardFree(userId, ticket)
        // A store that never answers can't keep a free account's ads away.
        if (!cancelled) storeWait ??= window.setTimeout(() => setFreeUnlessStore(userId), PROFILE_QUIET_MS)
      }
      if (plan === 'pro' && applyProfile(userId, answer, ticket, { planOnly: built || cancelled, built, launch: true })) {
        shown = answer
        setProfileLoaded(true)
      }
    }
    void (async () => {
      try {
        let ticket = profileOrder.start()
        let p = await fetchMyProfile()
        if (p && !cancelled) {
          nameRetryUnansweredRef.current = null
          window.clearTimeout(retryWait)
          setProfileRead((current) => answeredRead(current, userId))
        }
        if (p) hear(p, ticket)
        if (
          !cancelled &&
          p &&
          !p.isPro &&
          isStoreBillingConfigured()
        ) {
          const asked = profileOrder.start()
          const read = p
          // The screen stops waiting; the load doesn't. Nothing here is an answer: the plan,
          // its 7 days and a held wine all wait for the store as before (#564).
          screenWait = window.setTimeout(() => {
            if (accountRef.current !== userId) return
            early = read
            setProfile((current) => (current?.id === userId ? current : { ...read, isPro: proRef.current }))
            setShownBeforeStore(userId)
          }, STORE_WAIT_MS)
          const store = await askStoreForPro(userId)
          window.clearTimeout(screenWait)
          // Bought or restored since it was asked: Pro stays on, and so does the way to link it.
          if (store === 'inactive' && profileOrder.storeSaysFree(userId, asked)) endProRefused(userId)
          // Subscribed, but the server doesn't know: Pro all the same, like a purchase
          // that couldn't be linked (Matt, #525). Not for whoever signed in since.
          const unlinked =
            store === 'unconfirmed' && accountRef.current === userId && profileOrder.storeSaysPro(userId, asked)
          const active = store === 'confirmed' || unlinked
          if (unlinked) setProRefused({ userId, bought: true })
          if (store === 'confirmed') {
            endProRefused(userId)
            void sendQueueAgain(userId)
          }
          if (active) {
            // The store or the server just confirmed Pro, so a failed second read doesn't undo it.
            // Confirmed by the server but started over since: a "free" that comes after this still
            // counts, but not one the new load read before it and hasn't used yet (#908).
            const late = cancelled && !unlinked
            if (late && accountRef.current === userId) profileOrder.serverConfirmed(userId, asked)
            ticket = late ? asked : profileOrder.start()
            p = { ...p, isPro: true }
            hear(p, ticket, true)
            // Something newer was used already. The server may have been told since, so it is asked.
            if (late && shown !== p && accountRef.current === userId) void refreshProfile()
          }
          if (active && !cancelled) {
            const next = profileOrder.start()
            const confirmed = await fetchMyProfile().catch(() => null)
            if (confirmed) {
              p = confirmed
              ticket = next
              hear(p, ticket)
            }
          }
        }
        if (!cancelled && p) {
          try {
            await prepareReferralForSession()
            const next = profileOrder.start()
            const refreshed = await fetchMyProfile()
            if (refreshed) {
              p = refreshed
              ticket = next
              hear(p, ticket)
            }
          } catch {
            // Invite attach retries the next time a wine is saved.
          }
        }
        if (!cancelled) {
          // Nothing read since the screen got it: a name may have been saved meanwhile, so only the plan is news.
          const outOfDate = p !== null && p !== shown && !applyProfile(userId, p, ticket, { planOnly: p === early, launch: true })
          // No answer isn't "free": the saved plan stands.
          settleProfileLoad(userId, p === null)
          if (p !== null) {
            launchCheckedRef.current = userId
            setLaunchChecked(userId)
          }
          // Pro was unlocked while this was on its way and nothing has been read since.
          if (outOfDate && profileLoadRef.current?.state === 'failed') void refreshProfile()
        }
      } catch {
        if (!cancelled) settleProfileLoad(userId, true)
      }
      finally {
        if (!cancelled) {
          launchRunningRef.current = false
          setProfileLoaded(true)
        }
      }
    })()
    return () => {
      cancelled = true
      launchRunningRef.current = false
      window.clearTimeout(quiet)
      window.clearTimeout(retryWait)
      window.clearTimeout(storeWait)
      window.clearTimeout(screenWait)
    }
    // Keyed on the account id: `cloudUser` is a new object on every token refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id, accountOnline, profileRetry])

  useEffect(() => {
    if (!cloudUser?.id) return
    const reloadProfile = () => void refreshProfile()
    window.addEventListener(PROFILE_CHANGED_EVENT, reloadProfile)
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, reloadProfile)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id])

  useEffect(() => {
    if (!cloudUser) {
      setFriendCount(0)
      setFriendCountLoaded(true)
      return
    }
    if (!accountOnline) {
      setFriendCountLoaded(true)
      return
    }
    let cancelled = false
    setFriendCountLoaded(false)
    const read = friendCircle.startRead(cloudUser.id)
    fetchFriendships(cloudUser.id)
      .then((rows) => {
        if (cancelled) return
        friendCircle.takeList(read, rows, true)
        setFriendCount(friendIdsOf(friendCircle.current()).length)
      })
      .catch(() => {
        // The names and ratings already here stay.
        if (!cancelled) setFriendCount(0)
      })
      .finally(() => {
        if (!cancelled) setFriendCountLoaded(true)
      })
    return () => {
      cancelled = true
    }
    // Keyed on the account id: `cloudUser` is a new object on every token refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id, accountOnline])

  useEffect(() => {
    badgeHydratedRef.current = false
    badgeFriendCountRef.current = 0
    earnedBadgeTiersRef.current = null
    completedJourneysRef.current = new Set()
    setCompletedJourneys(new Set())
    progressSyncedRef.current = false
    setProgressSynced(false)
    badgeCellarBaselineRef.current = null
    xpFeedbackReadyRef.current = false
    pendingXpRef.current = null
    setXpToastItems([])
  }, [cloudUser?.id, offlineMode])

  // Back after being away: sync progress again, for what was earned meanwhile.
  const wasAwayRef = useRef(false)
  useEffect(() => {
    if (away) wasAwayRef.current = true
    else if (accountOnline && wasAwayRef.current) {
      wasAwayRef.current = false
      progressSyncedRef.current = false
      badgeCellarBaselineRef.current = null
      xpFeedbackReadyRef.current = false
      setProgressSynced(false)
    }
  }, [away, accountOnline])

  useEffect(() => {
    if (!cloudUser) {
      progressSyncedRef.current = true
      setProgressSynced(true)
      return
    }
    if (!cellarProgressReady || progressSyncedRef.current) return
    /** The badges and journeys kept on this phone. */
    const takeLocal = () => {
      ensureBadgeHydrated()
      const localJourneys = loadCompletedJourneysLocal()
      completedJourneysRef.current = localJourneys
      setCompletedJourneys(localJourneys)
      progressSyncedRef.current = true
      setProgressSynced(true)
    }
    if (!accountOnline) {
      if (away) takeLocal()
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const discarded = await discardLocalProgressIfReset(cloudUser.id)
        if (discarded && !cancelled) setProgressResetTick((tick) => tick + 1)
        const cellar = asSettled(winesRef.current)
        const syncedJourneys = await syncJourneyCompletions(cloudUser.id, cellar)
        if (cancelled) return
        completedJourneysRef.current = syncedJourneys
        referralCountRef.current = profile?.qualifiedReferralCount ?? 0
        badgeFriendCountRef.current = friendCount
        const liveBadges = snapshotFromBadgeInput(
          buildBadgeInput(cellar, friendCount),
        )
        const syncedBadges = await syncEarnedBadgeTiersWithCellar(cloudUser.id, liveBadges, (held, earned) =>
          progressUpload.synced(cloudUser.id, held, earned),
        )
        if (!cancelled) {
          earnedBadgeTiersRef.current = syncedBadges
          saveEarnedBadgeTiers(syncedBadges)
          saveCompletedJourneysLocal(syncedJourneys)
          setCompletedJourneys(syncedJourneys)
          badgeHydratedRef.current = true
          progressSyncedRef.current = true
          setProgressSynced(true)
        }
      } catch {
        if (!cancelled) takeLocal()
      }
    })()
    return () => {
      cancelled = true
    }
  }, [
    cloudUser?.id,
    cloudUser,
    away,
    accountOnline,
    cellarProgressReady,
    ensureBadgeHydrated,
    progressUpload,
    buildBadgeInput,
    asSettled,
    friendCount,
    profile?.qualifiedReferralCount,
  ])

  useEffect(() => {
    // progressSynced state lags the ref. On the commit that signs in, state is
    // still true from the signed-out session while the ref is already false.
    // Arming that frame stores the empty cellar, and the real cellar then
    // looks like a fresh points award.
    const action = decideXpCellarFeedback({
      badgeReady,
      progressSynced: progressSyncedRef.current,
      feedbackArmed: xpFeedbackReadyRef.current,
      baseline: badgeCellarBaselineRef.current,
      wines,
    })
    if (action === 'wait') return

    badgeFriendCountRef.current = friendCount
    if (action === 'ignore') return

    if (action === 'arm') {
      badgeCellarBaselineRef.current = wines
      ensureBadgeHydrated()
      xpFeedbackReadyRef.current = true
      const pending = pendingXpRef.current
      pendingXpRef.current = null
      if (pending) pushXpFeedback(pending.previous, pending.next)
      return
    }

    const previousWines = badgeCellarBaselineRef.current
    badgeCellarBaselineRef.current = wines
    if (!previousWines) return

    ensureBadgeHydrated({ seedIfMissing: false })
    const previousInput = buildBadgeInput(previousWines, badgeFriendCountRef.current)
    const nextInput = buildBadgeInput(wines, badgeFriendCountRef.current)
    applyBadgeProgressChange(previousInput, nextInput)
    pushXpFeedback(previousInput, nextInput)
  }, [
    wines,
    badgeReady,
    friendCount,
    applyBadgeProgressChange,
    buildBadgeInput,
    ensureBadgeHydrated,
    pushXpFeedback,
  ])

  // Asks for a name while the person's is one nobody chose (#610).
  // A guest's profile says nothing about the name they saved their account with: wait for the next read.
  const guestProfileRef = useRef<UserProfile | null>(null)
  if (isGuest) guestProfileRef.current = ownProfile
  const [, setNamePromptTick] = useState(0)
  const namePromptDue = namePromptShouldShow({
    profile: profileReady && ownProfile !== guestProfileRef.current ? ownProfile : null,
    signInEmail: cloudUser?.email,
    guest: isGuest,
    guideOpen,
  })
  const namePrompt = namePromptDue && accountId ? (
    <NamePromptCard
      name={ownProfile?.displayName.trim() ?? ''}
      onChoose={() => {
        setNameEdit({ accountId, from: view, tab: lastNativeTabRef.current, scrollTop: contentRef.current?.scrollTop ?? 0 })
        setFriendView(null)
        setAccountHighlight(false)
        setProfileSettingsSection('profile')
        setView('more')
      }}
      onDismiss={() => {
        snoozeNamePrompt(accountId)
        setNamePromptTick((n) => n + 1)
      }}
    />
  ) : null

  // A profile that didn't load may hold an answer. Asking anyway would cover the
  // saved wines on an offline launch.
  const profileUnknown = Boolean(cloudUser) && (!profileReady || !profile || Boolean(away))

  // Taste vs value means little before there is anything to rank. New
  // cellars rank "both equally" until the third rated wine, then we ask once.
  const ratedTriedCount = cellarTried.filter((wine) => compositeScore(wine, rankingPreference) > 0).length
  const rankingQuestionDue = ratedTriedCount >= RANKING_QUESTION_AFTER

  // Wait until nothing else is on screen: the reveal, the share sheet, the
  // wine form, the paywall, the upload offer or a half-typed account deletion.
  const [deletingAccount, setDeletingAccount] = useState(false)
  const otherSheetOpen = Boolean(
    // The import too: a shared file can open it before the profile says whether to ask (#940).
    rankReveal || topShare || formOpen || paywallSource || uploadOffer || guideOpen || tasteQuiz || yearRecapOpen || deletingAccount || historyImportOpen,
  )

  useEffect(() => {
    setRankingSetupOpen(
      rankingPromptShouldOpen({
        due: rankingQuestionDue,
        otherSheetOpen,
        profilePref: profile?.rankingPreference,
        profilePending: profileUnknown,
        skippedThisSession: rankingPromptSkippedFor(rankingSkippedBy, cloudUser?.id),
        userId: cloudUser?.id,
      }),
    )
  }, [
    profile?.rankingPreference,
    cloudUser,
    profileUnknown,
    progressResetTick,
    rankingQuestionDue,
    otherSheetOpen,
    rankingSkippedBy,
  ])

  // Count the question once per session and account, even if a sheet hides and reshows it.
  useEffect(() => {
    const account = rankingPromptAccount(cloudUser?.id)
    if (!rankingSetupOpen || rankingPromptShownForRef.current === account) return
    rankingPromptShownForRef.current = account
    track({
      name: 'ranking_preference_prompt_shown',
      props: { rated_count: ratedTriedCount, reasked: rankingPromptSnoozedAt(cloudUser?.id) != null },
    })
  }, [rankingSetupOpen, ratedTriedCount, cloudUser?.id])

  useEffect(() => {
    document.documentElement.classList.toggle('user-guide-open', guideOpen)
    return () => document.documentElement.classList.remove('user-guide-open')
  }, [guideOpen])

  useLayoutEffect(() => {
    setExampleDismissed(hasDismissedCellarExample(exampleUserId))
  }, [exampleUserId])

  useEffect(() => {
    if (!guideOpen) return
    const step = USER_GUIDE_STEPS[guideStep]
    if (!step) return
    setFriendView(null)
    setProfileSettingsSection('menu')
    setView(step.tab)
    if (step.segment) setCellarSegment(step.segment)
  }, [guideOpen, guideStep])

  useEffect(() => {
    if (guideBootedRef.current) return
    if (!mainAppShell || authGateScreen) return
    if (away) return
    if (cloudUser && !profileLoaded) return
    if (!forceGuide && !cellarReady && !cellarLoadFailed) return
    // rankingSetupOpen is set by an effect, so it can still read false in the
    // same commit the question becomes due. Check the condition directly.
    const rankingPending =
      rankingSetupOpen ||
      rankingPromptShouldOpen({
        due: rankingQuestionDue,
        otherSheetOpen: false,
        profilePref: profile?.rankingPreference,
        profilePending: profileUnknown,
        skippedThisSession: rankingPromptSkippedFor(rankingSkippedBy, cloudUser?.id),
        userId: cloudUser?.id,
      })
    if (rankingPending) return
    guideBootedRef.current = true
    if (!shouldOpenUserGuide(forceGuide)) return
    setGuideStep(0)
    setGuideOpen(true)
  }, [
    mainAppShell,
    authGateScreen,
    away,
    rankingSetupOpen,
    cellarReady,
    cellarLoadFailed,
    profileLoaded,
    profileUnknown,
    cloudUser,
    forceGuide,
    profile?.rankingPreference,
    rankingQuestionDue,
    rankingSkippedBy,
  ])

  // Taste quiz: the copy on this device straight away, then the account's,
  // keeping whichever was taken more recently.
  const tasteUserId = cloudUser?.id ?? null
  useEffect(() => {
    let cancelled = false
    // A quiz taken before signing in carries over to the account.
    const local = loadLocalTastePrior(tasteUserId) ?? (tasteUserId ? loadLocalTastePrior(null) : null)
    setTastePrior(local)
    if (!tasteUserId || !configured) {
      setTastePriorLoaded(true)
      return
    }
    if (!accountOnline) {
      setTastePriorLoaded(false)
      return
    }
    // Until the account answers, don't offer the quiz: they may have taken it
    // on another phone.
    setTastePriorLoaded(false)
    void fetchTastePrior(tasteUserId)
      .then((remote) => {
        if (cancelled) return
        // Scan results can offer the quiz before the account answers: keep one taken since.
        const best = newerTastePrior(loadLocalTastePrior(tasteUserId) ?? local, remote)
        setTastePrior(best)
        saveLocalTastePrior(tasteUserId, best)
        // Taken offline or before sign-in: save it to the account now.
        if (best && best !== remote) void saveTastePrior(best).catch(() => {})
        setTastePriorLoaded(true)
      })
      .catch(() => {
        // Offline: keep the device copy and don't offer the quiz this launch.
      })
    return () => {
      cancelled = true
    }
  }, [tasteUserId, configured, accountOnline])

  // The quiz's first answer, sent again on each launch so it follows the
  // account to a new phone or a fresh analytics session.
  const userIntent = tastePrior?.answers.intent
  useEffect(() => {
    if (isUserIntent(userIntent)) setUserProperties({ user_intent: userIntent })
  }, [userIntent])

  // Offer the quiz as a card on the cellar, never as a sheet over a first
  // launch: people see their cellar first and take the quiz when they choose.
  const [tasteQuizDismissed, setTasteQuizDismissed] = useState(() => hasSkippedTasteQuiz(tasteUserId))
  useEffect(() => {
    setTasteQuizDismissed(hasSkippedTasteQuiz(tasteUserId))
  }, [tasteUserId])
  const tasteQuizPromptVisible =
    tastePriorLoaded && !tastePrior && !tasteQuizDismissed && !away && (!cloudUser || profileReady)

  function dismissTasteQuizPrompt() {
    markTasteQuizSkipped(tasteUserId)
    setTasteQuizDismissed(true)
  }

  async function completeTasteQuiz(prior: TastePrior) {
    setTastePrior(prior)
    saveLocalTastePrior(tasteUserId, prior)
    if (accountOnlineRef.current && configured) {
      // Kept on the device if this fails; the next launch saves it.
      await saveTastePrior(prior).catch(() => {})
    }
  }

  function closeTasteQuiz(skipped: boolean) {
    if (skipped && !tastePrior) dismissTasteQuizPrompt()
    setTasteQuiz(null)
  }

  function openTasteQuiz() {
    setTasteQuiz({ retake: Boolean(tastePrior) })
  }

  usePushNotifications({
    userId: (configured && cloudUser?.id) || null,
    online: accountOnline,
    signedOut: configured && !authLoading && !user,
  })

  useEffect(() => {
    function onFriendsPush(e: Event) {
      const tab = (e as CustomEvent<{ tab: 'feed' | 'manage' }>).detail?.tab ?? 'feed'
      setFriendView(null)
      setView('friends')
      setFriendsRequestedTab(tab)
    }
    window.addEventListener(PUSH_NAV_EVENT, onFriendsPush)
    window.addEventListener(FRIENDS_PUSH_EVENT, onFriendsPush)
    return () => {
      window.removeEventListener(PUSH_NAV_EVENT, onFriendsPush)
      window.removeEventListener(FRIENDS_PUSH_EVENT, onFriendsPush)
    }
  }, [])

  useEffect(() => {
    if (view !== 'more') setAccountHighlight(false)
  }, [view])

  // Trial reminder pushes open the subscription settings.
  useEffect(() => {
    if (!cloudUser) return

    function openAccountFromReturn() {
      goToAccount(true)
    }

    window.addEventListener(ACCOUNT_EVENT, openAccountFromReturn)
    return () => window.removeEventListener(ACCOUNT_EVENT, openAccountFromReturn)
    // Keyed on the account id: `cloudUser` is a new object on every token refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id])

  // Persist offline cellar locally.
  useEffect(() => {
    if (offlineMode) saveWines(wines)
  }, [wines, offlineMode])

  // The Friday dinner push opens the Add tab, ready to scan a wine list.
  useEffect(() => {
    const onScan = () => {
      if (!takePendingScan()) return
      setFriendView(null)
      setView('scan')
    }
    window.addEventListener(SCAN_EVENT, onScan)
    onScan()
    return () => window.removeEventListener(SCAN_EVENT, onScan)
  }, [])

  useHowWasIt({
    // Screenshot builds have no account, and without one nothing cancels a reminder.
    userId: cloudUser?.id ?? (SCREENSHOT_MODE ? 'screenshot' : null),
    ready: cellarReady,
    wines,
    // Opens the form to log and rate that wine.
    onOpen: (wine) => {
      track({ name: 'how_was_it_opened', props: {} })
      setView('cellar')
      if (!canAddTriedWine(triedCount(wines), pro)) {
        openPaywall('cellar_full')
        return
      }
      setFormMode('tried')
      setEditing(wine)
      setFormCreate(false)
      setFormOpen(true)
    },
  })

  // When the connection or the app comes back: send changes made without signal,
  // and load the profile if that failed.
  useEffect(() => {
    if (!cloudUser?.id) return
    const userId = cloudUser.id
    const flush = () => void flushCellarOutboxRef.current()
    const onOnline = () => {
      // Away, the account's return does all this, in order.
      if (awayRef.current) return
      flush()
      retryProfile()
      void retryScanReturns(userId)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || awayRef.current) return
      flush()
      void retryScanReturns(userId)
      if (profileLoadRef.current?.state === 'failed') retryProfile()
      // Someone may have blocked, removed or accepted this person meanwhile.
      if (accountOnlineRef.current) void friendCircle.catchUp(userId)
      // A purchase the server missed may be there by now (#603).
      if (unlinkedRef.current && accountOnlineRef.current && navigator.onLine !== false && mayCheckLink(linkAskedAtRef.current)) {
        void linkProRef.current()
      }
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cloudUser?.id, friendCircle])

  const rankById = useMemo(() => {
    // A place among a few of the wines isn't the place in the cellar.
    if (noCopy) return new Map<string, number>()
    // Only rated wines earn a place; a bottle saved without a score shows a dash.
    const ordered = cellarTried
      .filter((w) => compositeScore(w, rankingPreference) > 0)
      .sort((a, b) => compareByRank(a, b, rankingPreference))
    return new Map(ordered.map((w, i) => [w.id, i + 1]))
  }, [cellarTried, rankingPreference, noCopy])

  const cellarPriceBounds = useMemo(() => {
    const base = cellarSegment === 'wishlist' ? cellarWishlist : cellarTried
    return priceBoundsFromWines(base)
  }, [cellarSegment, cellarTried, cellarWishlist])

  const effectiveSort = cellarSegment === 'wishlist' && sortKey === 'rating' ? 'addedAt' : sortKey
  /** The filters that count on this side: a wine to try has no heart and no tags. */
  const cellarFilters = useMemo<CellarFilters>(
    () => ({
      favorites: cellarSegment === 'tried' && favoriteFilter,
      type: typeFilter,
      price: priceFilter,
      tag: cellarSegment === 'tried' ? tagFilter : null,
    }),
    [cellarSegment, favoriteFilter, typeFilter, priceFilter, tagFilter],
  )
  const cellarFiltered =
    cellarFilters.favorites ||
    cellarFilters.type !== 'All' ||
    cellarFilters.tag != null ||
    isPriceFilterActive(cellarFilters.price, cellarPriceBounds)
  const cellarNarrowed = cellarFiltered || search.trim() !== ''
  const visible = useMemo(() => {
    const base = cellarSegment === 'wishlist' ? cellarWishlist : cellarTried
    const list = base.filter((w) => wineMatchesFilters(w, cellarFilters, cellarPriceBounds) && wineMatchesSearch(w, search))
    return sortWines(list, effectiveSort, rankingPreference)
  }, [cellarSegment, cellarTried, cellarWishlist, search, cellarFilters, cellarPriceBounds, effectiveSort, rankingPreference])
  const bands = useMemo(
    () => (cellarSegment === 'tried' ? cellarBands(visible, effectiveSort, rankingPreference) : []),
    [cellarSegment, visible, effectiveSort, rankingPreference],
  )
  /** A search with no match here may have one on the other side: "have I had it?" gets an answer either way. */
  const foundOnOtherSide = useMemo(() => {
    if (visible.length > 0 || !search.trim()) return 0
    return (cellarSegment === 'wishlist' ? cellarTried : cellarWishlist).filter((w) => wineMatchesSearch(w, search)).length
  }, [visible, search, cellarSegment, cellarTried, cellarWishlist])

  /** Wines here that the search finds and the filters leave out: they are not missing, and must not be said to be. */
  const hiddenByFilters = useMemo(() => {
    if (visible.length > 0 || !search.trim() || !cellarFiltered) return 0
    return countMatches(cellarSegment === 'wishlist' ? cellarWishlist : cellarTried, search, NO_CELLAR_FILTERS, null)
  }, [visible, search, cellarFiltered, cellarSegment, cellarTried, cellarWishlist])

  // The bar stays put over the list, so a change made from deep in it starts the new list at its first wine.
  const listStartRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = contentRef.current
    const start = listStartRef.current?.offsetTop
    if (el && start !== undefined && el.scrollTop > start) el.scrollTop = start
  }, [search, typeFilter, tagFilter, favoriteFilter, priceFilter, effectiveSort])

  // The first wines replace a page that may have been scrolled to reach its buttons (#986).
  const cellarEmpty = cellarTried.length === 0
  useLayoutEffect(() => {
    if (!cellarEmpty && viewRef.current === 'cellar' && contentRef.current) contentRef.current.scrollTop = 0
  }, [cellarEmpty])

  const cellarTagFilters = useMemo(
    () => filterTagsForCellar(cellarTried, pro),
    [cellarTried, pro],
  )

  const cellarSortOptions = useMemo(
    () =>
      cellarSegment === 'wishlist'
        ? SORT_OPTIONS.filter((o) => o.key !== 'rating')
        : SORT_OPTIONS,
    [cellarSegment],
  )

  const stats = useMemo(() => {
    if (cellarTried.length === 0) return null
    const rated = cellarTried.filter((w) => wineEnjoyment(w) > 0)
    const avg =
      rated.length === 0
        ? null
        : rated.reduce((sum, w) => sum + compositeScore(w, rankingPreference), 0) / rated.length
    return { count: cellarTried.length, avg }
  }, [cellarTried, rankingPreference])

  // Search and filters stay until the person takes them off, however short the list
  // (#1014). So whenever one is on, the bar is there to show it and undo it. Once
  // shown for that it stays until they leave the list: taking the last one off must
  // not pull the search box, or the open sheet, from under them.
  const segmentCount = cellarSegment === 'wishlist' ? cellarWishlist.length : cellarTried.length
  const [barHeldOn, setBarHeldOn] = useState<CellarSegment | null>(null)
  const holdBarOn = view === 'cellar' && (cellarNarrowed || barHeldOn === cellarSegment) ? cellarSegment : null
  if (holdBarOn !== barHeldOn) setBarHeldOn(holdBarOn)
  const cellarBarShown = segmentCount > 0 && (segmentCount >= CELLAR_TOOLS_MIN || cellarNarrowed || holdBarOn !== null)
  // An emptied cellar, as after signing out, starts clean.
  const noWines = cellarTried.length === 0 && cellarWishlist.length === 0
  useEffect(() => {
    if (!noWines) return
    setSearch('')
    setTypeFilter('All')
    setTagFilter(null)
    setPriceFilter(null)
    setFavoriteFilter(false)
  }, [noWines])

  const cellarTypes = useMemo(() => {
    const base = cellarSegment === 'wishlist' ? cellarWishlist : cellarTried
    return WINE_TYPES.filter((type) => base.some((wine) => wine.type === type))
  }, [cellarSegment, cellarTried, cellarWishlist])

  // Predicted scores for the wishlist, worked out once per cellar change rather
  // than on every render of the app.
  const wishlistPredictions = useMemo(
    () => new Map(cellarWishlist.map((wine) => [wine.id, predictScore(wine, cellarTried, rankingPreference, tastePrior)])),
    [cellarWishlist, cellarTried, rankingPreference, tastePrior],
  )

  function showTried() {
    setCellarSegment('tried')
    if (!sortPicked) setSortKey('rating')
  }

  function showWantToTry() {
    setCellarSegment('wishlist')
    setTagFilter(null)
    setPriceFilter(null)
    setSortKey((k) => (k === 'rating' ? 'addedAt' : k))
  }

  function changeFilters(next: CellarFilters) {
    setTypeFilter(next.type)
    setPriceFilter(next.price)
    // Want to try has neither, and leaves the ones set on Tried alone.
    if (cellarSegment === 'wishlist') return
    setFavoriteFilter(next.favorites)
    setTagFilter(next.tag)
  }

  // Your year in wine: worked out from the cellar, only when someone can see it.
  const recapYear = recapYearFor()
  const yearRecap = useMemo(
    () => buildYearInWine(cellarTried, recapYear, rankingPreference, friendNameById),
    [cellarTried, recapYear, rankingPreference, friendNameById],
  )
  const yearRecapReady = hasYearToRecap(yearRecap)
  // Levels, badges and challenges from the year, only while the recap is open.
  const yearProgress = useMemo(() => {
    if (!yearRecapOpen) return null
    const earnedTiers = loadEarnedBadgeTiers() ?? lockedBadgeSnapshot()
    return buildYearProgress({
      wines,
      year: recapYear,
      earnedTiers,
      currentLevel: computePlayerLevel({ wines, friendCount, completedJourneys }, earnedTiers).level,
    })
  }, [yearRecapOpen, wines, recapYear, completedJourneys, friendCount])

  function openYearRecap(source: 'profile' | 'cellar_banner') {
    track({ name: 'year_recap_opened', props: { source, year: recapYear } })
    setYearRecapOpen(true)
  }

  const atFreeLimit = !canAddTriedWine(triedCount(wines), pro)
  const rhythm = useMemo(() => computeTastingRhythm(wines), [wines])

  // One promo above the Cellar list at a time (DESIGN.md, Screen layout): a
  // guest's unfinished code first, because their wines aren't safe yet and the
  // card is the way back to it (#931), then a limit, the time-limited year recap
  // and the rest. The others wait their turn, so wines show above the fold.
  const cellarPromo: 'code' | 'limit' | 'recap' | 'guest' | 'quiz' | null =
    cellarSegment !== 'tried'
      ? null
      : emailCode
        ? 'code'
        : atFreeLimit
          ? 'limit'
          : noCopy
            ? null
            : yearRecapReady && isRecapSeason() && !recapBannerDismissed
              ? 'recap'
              : isGuest && guestNudgeDue(cellarTried.length, guestNudgeTick)
                ? 'guest'
                : cellarTried.length > 0 && tasteQuizPromptVisible
                  ? 'quiz'
                  : null
  const nearFreeLimit = !pro && !atFreeLimit && cellarTried.length >= FREE_WINE_LIMIT - 2
  const atWishlistLimit = !pro && wishlistCount(wines) >= FREE_WISHLIST_LIMIT

  function goToAddTab() {
    setFriendView(null)
    setView('scan')
  }

  function goToInsightsTab() {
    setFriendView(null)
    setView('insights')
  }

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
    setFormCreate(false)
    setAutoOpenScan(false)
  }

  function showExistingWine(wine: Wine) {
    setFormOpen(false)
    setEditing(null)
    setAutoOpenScan(false)
    setFriendView(null)
    setView('cellar')
    setCellarSegment('tried')
    window.setTimeout(() => {
      document.getElementById(`wine-card-${wine.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 60)
  }

  function openCellarWine(wine: Wine) {
    setFriendView(null)
    setView('cellar')
    setCellarSegment('tried')
    setFormMode('tried')
    setEditing(wine)
    setFormCreate(false)
    setFormOpen(true)
  }

  function finishGuide() {
    if (cloudUser) markUserGuideSeen(cloudUser.id)
    setGuideOpen(false)
  }

  function replayUserGuide() {
    setFriendView(null)
    setFormOpen(false)
    setAutoOpenScan(false)
    setGuideStep(0)
    setGuideOpen(true)
  }

  function guideScan(destination: AddWineDestination) {
    finishGuide()
    startAddWine(destination, true)
  }

  function startAddWine(destination: AddWineDestination, openScan: boolean | File) {
    if (destination === 'tried' && atFreeLimit) {
      openPaywall('cellar_full')
      return
    }
    if (destination === 'wishlist' && atWishlistLimit) {
      openPaywall('wishlist_full')
      return
    }
    formMethodRef.current = 'manual'
    setFormMode(destination)
    setEditing(null)
    setFormCreate(false)
    setAutoOpenScan(openScan instanceof File ? oneUsePhoto(openScan, cloudUser?.id) : openScan)
    setFormOpen(true)
  }

  /** A menu wine whose type nobody could read: the form asks before it goes on the wishlist (#537). */
  function openMenuWishlistDraft(wine: WineDraft) {
    formMethodRef.current = 'menu'
    setFormMode('wishlist')
    setEditing(wine)
    setFormCreate(true)
    setFormFromScan(true)
    setAutoOpenScan(false)
    setFormOpen(true)
  }

  function openTriedDraft(wine: WineDraft, method: WineAddMethod = 'menu') {
    if (atFreeLimit) {
      openPaywall('cellar_full')
      return
    }
    formMethodRef.current = method
    setFormMode('tried')
    setEditing(wine)
    setFormCreate(true)
    setFormFromScan(method === 'menu')
    setAutoOpenScan(false)
    setFormOpen(true)
  }

  function wineIsInCellar(wine: Wine): boolean {
    return inYourCellar(wines, wine)
  }

  async function applyRankingPreference(
    preference: RankingPreference,
    source: 'quiz' | 'prompt' | 'settings',
  ) {
    // Kept on the profile, so it can't change without it.
    if (cloudUser && !accountOnlineRef.current) throw new Error(NEEDS_CONNECTION)
    saveLocalRankingPreference(preference)
    if (cloudUser) {
      const updatedProfile = await updateRankingPreference(preference)
      handleProfileSaved(updatedProfile)
    }
    setWines((prev) => {
      const next = prev.map((w) => applyCompositeRating(w, preference))
      if (cloudUser) {
        // A wine being undone waits in the queue for its turn.
        const held = next.filter((wine) => isUndoing(wine.id))
        if (held.length > 0) {
          saveOutbox(cloudUser.id, held.reduce((queue, wine) => queueUpsert(queue, wine, preference, Date.now(), proRef.current), loadOutbox(cloudUser.id)))
        }
        bulkUpsertWines(cloudUser.id, next.filter((wine) => !held.includes(wine)), preference).catch(() => {
          // Local ranks still updated; cloud sync can retry on next save.
        })
      }
      return next
    })
    setRankingSetupOpen(false)
    track({ name: 'ranking_preference_set', props: { preference, source } })
  }

  async function handleRankingPreferenceChoose(preference: RankingPreference) {
    setRankingSetupBusy(true)
    try {
      await applyRankingPreference(preference, 'prompt')
    } catch (e) {
      showError(failureMessage("Couldn't save your ranking preference.", e), e)
    } finally {
      setRankingSetupBusy(false)
    }
  }

  /** "Not now": nothing is saved to the profile or the setup flag; rankings stay balanced. */
  function handleRankingPreferenceSkip() {
    snoozeRankingPrompt(cloudUser?.id)
    setRankingSkippedBy(rankingPromptAccount(cloudUser?.id))
    setRankingSetupOpen(false)
    track({ name: 'ranking_preference_prompt_dismissed', props: { rated_count: ratedTriedCount } })
  }

  /** Whether a tried wine waits for Pro, as far as this phone knows: the server took it for a free account's, and it was refused or is past the free limit. */
  function needsProLinked(wine: Wine, newlyTried: boolean): boolean {
    if (!cloudUser || wine.status === 'wishlist') return false
    const waiting = waitingForPro(loadOutbox(cloudUser.id))
    // The refusal itself is forgotten with the app; the wines it left waiting aren't.
    const known =
      unlinkedRef.current ||
      (waiting.length > 0 &&
        isUnlinked({ accountId, refused: { userId: cloudUser.id, bought: false }, pro: proRef.current, profile: ownProfile }))
    return (
      known &&
      (unsentChanges.isForPro(wine.id) || waiting.includes(wine.id) || (newlyTried && triedCount(winesRef.current) > FREE_WINE_LIMIT))
    )
  }

  /**
   * False when the wine wasn't kept. `onRefused` hears it when the server refused it
   * while the screen says Pro (a purchase it hasn't caught up with), so an upgrade
   * offer would be wrong, and the phone had no room to keep it. `onKept` hears it when
   * the send failed and the wine waits on this phone.
   */
  async function persistWine(
    wine: Wine,
    onRefused: (message: string) => void = showError,
    onKept: (message: string, error: unknown) => void = showError,
  ): Promise<boolean> {
    // A change that has to wait but finds no room on the phone isn't made: nothing would ever send it.
    const queue = cloudUser !== null && mustQueue(wine.id)
    if (cloudUser && queue && !queueChange(cloudUser.id, wine)) {
      onRefused(failureMessage("Couldn't save that.", undefined))
      return false
    }
    const previousWines = winesRef.current
    noRoomRef.current.delete(wine.id)
    // Build the next cellar here, not inside a setWines updater: React can run
    // an updater later, which left this empty and made the next render count the
    // whole cellar as new points (a favourite tap showed +144).
    const exists = previousWines.some((w) => w.id === wine.id)
    const nextWines = exists
      ? previousWines.map((w) => (w.id === wine.id ? wine : w))
      : [...previousWines, wine]
    setWines(nextWines)
    winesRef.current = nextWines
    // Without the rest of the cellar there is no saying what this earned: progress is worked out once it has loaded.
    const counted = !cellarUnknownRef.current
    if (counted) {
      badgeCellarBaselineRef.current = nextWines
      ensureBadgeHydrated({ seedIfMissing: false })
    }
    const previousInput = buildBadgeInput(previousWines, badgeFriendCountRef.current)
    const nextInput = buildBadgeInput(nextWines, friendCount)
    /** Badges and points for this change. */
    const announce = (from: BadgeInput, to: BadgeInput) => {
      if (!counted) return
      applyBadgeProgressChangeRef.current(from, to)
      if (xpFeedbackReadyRef.current) {
        pushXpFeedback(from, to)
      } else {
        const pending = pendingXpRef.current
        pendingXpRef.current = pending ? { previous: pending.previous, next: to } : { previous: from, next: to }
      }
    }
    // A newly tried wine sent straight away can be refused (the free cellar cap), so
    // it earns nothing until the server has answered.
    const before = previousWines.find((w) => w.id === wine.id)
    const newlyTried = wine.status !== 'wishlist' && before?.status !== 'tried'
    const waitsForServer = cloudUser !== null && !queue && newlyTried
    if (waitsForServer) awaitingRef.current.set(wine.id, before)
    let announced = !waitsForServer
    if (announced) announce(previousInput, nextInput)
    /** Kept after all. Not news for whoever signed in meanwhile. */
    const announceKept = () => {
      if (announced) return
      announced = true
      awaitingRef.current.delete(wine.id)
      if (accountRef.current !== cloudUser?.id) return
      // Against the cellar as it is now: it may have changed while this was on its way.
      const others = asSettled(winesRef.current).filter((w) => w.id !== wine.id)
      const kept = winesRef.current.find((w) => w.id === wine.id) ?? wine
      const friends = badgeFriendCountRef.current
      announce(
        buildBadgeInput(before ? [...others, before] : others, friends),
        buildBadgeInput([...others, kept], friends),
      )
    }
    if (cloudUser && queue) {
      const needsPro = needsProLinked(wine, newlyTried)
      if (awayRef.current) showToast(needsPro ? SAVED_UNTIL_PRO : SAVED_ON_PHONE)
      else {
        if (needsPro && newlyTried) showToast(SAVED_UNTIL_PRO)
        sendSoon()
      }
      if (needsPro) waitForPro(cloudUser.id, [wine.id])
    } else if (cloudUser) {
      const userId = cloudUser.id
      // Kept on the phone while it is on its way, in case the app is closed first (#525).
      // The queue passes over it meanwhile (`isSentDirectly`).
      const heldAt = Date.now()
      const sentAt = performance.now()
      const madeUnderPro = proRef.current
      holdUpsert(userId, wine, rankingPreference, heldAt, madeUnderPro)
      try {
        const wasQualified = profile?.referralStatus === 'qualified'
        // No answer in time is a dropped connection: the form doesn't wait for ever.
        const synced = await sendDirect(userId, wine.id, () =>
          withTimeLimit(SAVE_WAIT_MS, async (signal) => {
            const saved = await upsertWine(userId, wine, rankingPreference, { signal })
            letGo(userId, wine.id, heldAt)
            return saved
          }),
        )
        announceKept()
        const changedAgain = isQueued(userId, wine.id)
        sendSoon()
        // Changed again meanwhile: that change stays on screen, and is sent next.
        if (!changedAgain) {
          setWines((prev) => {
            const next = prev.map((w) => (w.id === wine.id ? synced : w))
            winesRef.current = next
            // The save already announced these points. The server row is a new
            // array, not a second award.
            if (counted) badgeCellarBaselineRef.current = next
            return next
          })
        }
        if (wine.status !== 'wishlist' && wine.rating > 0) {
          // Not waited for: the wine is in the account, and the form is done.
          void (async () => {
            await qualifyInvite(synced)
            const ticket = profileOrder.start()
            const nextProfile = await fetchMyProfile()
            if (!nextProfile) return
            applyProfile(userId, nextProfile, ticket)
            if (!wasQualified && nextProfile.referralStatus === 'qualified') {
              setReferralNotice(
                nextProfile.isPro
                  ? 'Your invite counted. Your friend has a month of Pro.'
                  : `Your invite counted. You have ${REFERRAL_MENU_SCAN_BONUS} extra free AI scans. Your friend gets a month of Pro when you subscribe.`,
              )
            }
          })().catch((e: unknown) => console.error(e))
        }
      } catch (e) {
        letGo(userId, wine.id, heldAt)
        // Changed or removed again while this was on its way: that one counts, whatever became of this.
        if (isQueued(cloudUser.id, wine.id)) {
          announceKept()
          sendSoon()
          return accountRef.current === cloudUser.id
        }
        if (keepsForPro(userId, [wine], e, sentAt, madeUnderPro)) {
          // As it was held on its way: the photo goes too, unless there is no room for it.
          holdUpsert(userId, wine, rankingPreference, heldAt, true, true)
          if (isQueued(userId, wine.id)) {
            announceKept()
            // It waits for its own account, and is no news to anyone else.
            if (accountRef.current !== userId) return false
            waitUntilLinked(userId, [wine.id], sentAt)
            return true
          }
        }
        if (isFreeCellarFullError(e)) {
          awaitingRef.current.delete(wine.id)
          if (accountRef.current !== cloudUser.id) return false
          setWines(previousWines)
          winesRef.current = previousWines
          if (counted) {
            badgeCellarBaselineRef.current = previousWines
            if (announced) applyBadgeProgressChangeRef.current(nextInput, previousInput)
          }
          noteProRefused(cloudUser.id, sentAt)
          if (proRef.current) onRefused(failureMessage("Couldn't save that.", e))
          else openPaywall('cellar_full')
          return false
        }
        announceKept()
        if (e instanceof Error && e.message === CONTENT_REJECTED_MESSAGE) {
          showError(e.message, e)
          return true
        }
        queueChange(cloudUser.id, wine)
        // Someone else has the app open now: it waits for its own account, and is no news to them.
        if (accountRef.current !== cloudUser.id) return false
        noteDirectFailure(cloudUser.id, [wine.id])
        onKept(
          isNetworkError(e) && !canTry()
            ? needsProLinked(wine, newlyTried)
              ? SAVED_UNTIL_PRO
              : SAVED_ON_PHONE
            : "Saved on this phone. It hasn't reached your account yet, so Decanti will try again.",
          e,
        )
      }
    }
    return true
  }

  /**
   * Whether a change goes to the queue first: the account can't be reached, its
   * token is waiting for a renewal that may fail, the cellar on its way may be
   * from before the change, the queue is being sent, or an older change to this
   * wine waits in it or is on its way, or its Undo is running. One change per wine
   * is sent at a time, so the last one made is the last to land, whatever becomes
   * of the others.
   */
  function mustQueue(wineId: string): boolean {
    return (
      awayRef.current !== null ||
      cellarLoadingRef.current ||
      !tokenHolds(sessionRef.current?.access_token) ||
      isUndoing(wineId) ||
      (cloudUser !== null &&
        (flushingOutboxRef.current.has(cloudUser.id) || isQueued(cloudUser.id, wineId) || isSentDirectly(cloudUser.id, wineId)))
    )
  }
  /** Saves and removals on their way outside the queue. A newer change to the same wine waits in the queue until its turn. */
  const directSendsRef = useRef(new Set<string>())
  function isSentDirectly(userId: string, wineId: string): boolean {
    return directSendsRef.current.has(`${userId}:${wineId}`)
  }
  /** The caller asks for the queue afterwards (`sendSoon`), since a newer change may have waited for this one. */
  async function sendDirect<T>(userId: string, wineId: string, send: () => Promise<T>): Promise<T> {
    const key = `${userId}:${wineId}`
    directSendsRef.current.add(key)
    try {
      return await send()
    } finally {
      directSendsRef.current.delete(key)
      progressUpload.sendEnded(userId, true)
    }
  }
  function isQueued(userId: string, wineId: string): boolean {
    return loadOutbox(userId).some((entry) => outboxEntryId(entry) === wineId)
  }
  /** Loading, the queue goes up by itself right after. Also asked after a save got through, for whatever else waits. */
  function sendSoon() {
    if (!cellarLoadingRef.current) void flushCellarOutboxRef.current()
  }
  /** Waits on this phone until the account can be reached. False when the phone had no room for it. */
  function queueChange(userId: string, ...changed: Wine[]): boolean {
    return saveOutbox(userId, queueWith(userId, changed))
  }
  /** The same for wines that wait for Pro, before they are let go of: with every photo in the queue, or not at all (#1026). */
  function queueWhole(userId: string, changed: Wine[]): boolean {
    return saveOutbox(userId, queueWith(userId, changed), true)
  }
  function queueWith(userId: string, changed: Wine[]): OutboxEntry[] {
    return changed.reduce((queue, wine) => queueUpsert(queue, wine, rankingPreference, Date.now(), proRef.current), loadOutbox(userId))
  }

  /** Without a connection it wasn't a try: the reconnect is the first. */
  function canTry(): boolean {
    return !awayRef.current && navigator.onLine !== false
  }
  function noteDirectFailure(userId: string, wineIds: string[]) {
    if (canTry()) unsentChanges.directSendFailed(userId, wineIds)
  }

  /** Send queued changes; see `lib/cellarSync.ts`. */
  const flushingOutboxRef = useRef(new Map<string, Promise<boolean>>())
  /** Wines the queue has sent and not yet settled, as `${userId}:${wineId}`: an Undo waits for these. */
  const queueSendsRef = useRef(new Set<string>())
  function queueSettled(userId: string) {
    for (const key of queueSendsRef.current) if (key.startsWith(`${userId}:`)) queueSendsRef.current.delete(key)
  }
  /** True when any change left the queue. */
  function flushCellarOutbox(byTimer = false): Promise<boolean> {
    const userId = cloudUser?.id
    if (!userId || away) return Promise.resolve(false)
    unsentChanges.sendStarted(byTimer)
    // One at a time for each account, each change sent once. Whoever asks meanwhile waits for the same one.
    const sending = flushingOutboxRef.current
    const running = sending.get(userId)
    if (running) return running
    const next = sendOutbox(userId).finally(() => {
      sending.delete(userId)
      queueSettled(userId)
      if (accountRef.current !== userId) return
      unsentChanges.sendEnded(userId, canTry(), (wineId) => isSentDirectly(userId, wineId) || isUndoing(wineId))
      if (canTry()) sayRestoreWaits(userId, stillWaiting(userId))
      sendHeldAgain()
    })
    sending.set(userId, next)
    void next.then((left) => progressUpload.sendEnded(userId, left))
    return next
  }
  /** Queued, and neither on its way outside the queue nor waiting for an Undo. */
  function stillWaiting(userId: string): string[] {
    return loadOutbox(userId).map(outboxEntryId).filter((id) => !isSentDirectly(userId, id) && !isUndoing(id))
  }
  /** The wines of a restored file, until they are in the account or their first failed send has been said. */
  const restoredRef = useRef<{ userId: string; ids: Set<string> } | null>(null)
  /** The cellar says what is unsent on a line of its own. A restore is started elsewhere, so it is said there (#663). */
  function sayRestoreWaits(userId: string, waiting: string[]) {
    const restored = restoredRef.current
    if (restored?.userId !== userId) return
    restoredRef.current = null
    if (viewRef.current !== 'cellar' && waiting.some((id) => restored.ids.has(id))) showError(unsentMessage(waiting.length))
  }
  function waitForPro(userId: string, wineIds: string[]) {
    markWaiting(userId, wineIds)
    unsentChanges.waitForPro(userId, wineIds)
  }
  /** The account whose queue has a wine the free cap refused, kept because the server may have missed a purchase (#564). */
  const heldForProRef = useRef<string | null>(null)
  /**
   * A full free cellar is no final answer while the screen says Pro, nor for a change
   * made under Pro until the launch check has had its answer: someone else signing in
   * here removes the saved plan, and a read that failed says nothing. `alongside`: this send already
   * holds one, and the send that follows answers them together, with one toast.
   */
  function holdForPro(userId: string, error: unknown, entry: OutboxEntry, sentAt: number, alongside: boolean): boolean {
    if (accountRef.current !== userId || !isFreeCellarFullError(error)) return false
    const loaded = profileLoadRef.current?.userId === userId && profileLoadRef.current.state === 'loaded'
    const checked = launchCheckedRef.current === userId
    const undecided = entry.op === 'upsert' && entry.pro === true && !(loaded && checked) && !hasSavedPlan(userId)
    if (!proRef.current && !undecided && !alongside) return false
    // The launch check ended unanswered and only a later read came: run it again, so the store is asked.
    if (!proRef.current && undecided && loaded && !launchRunningRef.current) setProfileRetry((n) => n + 1)
    heldForProRef.current = userId
    noteProRefused(userId, sentAt)
    // Those it left waiting before a restart are counted with it: they may not be asked about again.
    waitForPro(userId, [outboxEntryId(entry), ...waitingForPro(loadOutbox(userId))])
    return true
  }
  /**
   * Whether wines sent straight away and refused by a full free cellar stay on this phone, as the
   * queue's do (#586). Made under Pro by someone who has since left, they wait for their account.
   */
  function keepsForPro(userId: string, wines: Wine[], error: unknown, sentAt: number, madeUnderPro: boolean): boolean {
    if (!isFreeCellarFullError(error)) return false
    if (accountRef.current !== userId) return madeUnderPro
    const [first] = wines
    if (!first || !holdForPro(userId, error, { op: 'upsert', wine: first, queuedAt: 0, ...(madeUnderPro && { pro: true as const }) }, sentAt, false)) return false
    waitForPro(userId, wines.map((wine) => wine.id))
    return true
  }
  /** The same for wines added together: all of them wait, or none when the phone has no room. */
  function keepTogetherForPro(userId: string, wines: Wine[], error: unknown, sentAt: number, madeUnderPro: boolean): boolean {
    if (!keepsForPro(userId, wines, error, sentAt, madeUnderPro)) return false
    const before = loadOutbox(userId)
    if (queueWhatFits(userId, wines, rankingPreference, Date.now(), true, true).length > 0) {
      saveOutbox(userId, before)
      return false
    }
    if (accountRef.current !== userId) return true
    waitUntilLinked(userId, wines.map((wine) => wine.id), sentAt)
    return true
  }
  /** Says the wait for Pro, unless it was linked while these were on their way: then they go again at once. */
  function waitUntilLinked(userId: string, wineIds: string[], sentAt: number) {
    if (sentAt < refusalEndedAtRef.current) return sendSoon()
    noteDirectFailure(userId, wineIds)
    showToast(SAVED_UNTIL_PRO)
  }
  /** The plan was just settled: a send already running may have been answered before that, so another follows it. */
  async function sendQueueAgain(userId: string) {
    await flushingOutboxRef.current.get(userId)
    if (accountRef.current === userId) sendSoon()
  }
  // Not Pro after all: what was held gets the answer any free account gets.
  useEffect(() => {
    if (!cloudUser || pro || !profileLoaded || heldForProRef.current !== cloudUser.id) return
    heldForProRef.current = null
    void sendQueueAgain(cloudUser.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUser?.id, pro, profileLoaded, planReadFor, launchChecked])
  /** Whose "Try again" is running. */
  const [resendingFor, setResendingFor] = useState<string | null>(null)
  async function resendUnsent() {
    if (!cloudUser) return
    const userId = cloudUser.id
    setResendingFor(userId)
    // Long enough to see that the tap did something, when the answer comes at once.
    const seen = new Promise((resolve) => window.setTimeout(resolve, TRYING_MS))
    const send = async () => {
      // Until Pro is linked the server would only say no again.
      if (unlinked && unsentChanges.forPro > 0) await linkPro()
      if (accountRef.current === userId) await flushCellarOutboxRef.current()
    }
    await Promise.all([send(), seen]).finally(() => setResendingFor((current) => (current === userId ? null : current)))
  }
  async function sendOutbox(userId: string): Promise<boolean> {
    const isOpen = () => accountRef.current === userId
    /** Stops once the account has closed. What is already on its way then, the account gate checks. */
    const still = <T,>(send: () => Promise<T>): Promise<T> =>
      isOpen() && !awayRef.current ? send() : Promise.reject(new TypeError('Failed to fetch'))
    const keyOf = (entry: OutboxEntry) => `${outboxEntryId(entry)}:${entry.queuedAt}`
    const tried = new Set<string>()
    let left = false
    let holding = false
    /** When the one now on its way was sent: they go one at a time. */
    let sentAt = 0
    const hold = (error: unknown, entry: OutboxEntry) => {
      const held = holdForPro(userId, error, entry, sentAt, holding)
      holding ||= held
      return held
    }
    // Once one is held, the server would only say no to the other wines waiting for Pro.
    // They go with the next send, which linking Pro starts (#586).
    const forPro = (entry: OutboxEntry) =>
      holding && entry.op === 'upsert' && entry.wine.status !== 'wishlist' && (entry.waits === true || unsentChanges.isForPro(entry.wine.id))
    // The Undo each wine had when this round read the queue: one since then may have changed what waits.
    let undosThen = new Map<string, { running: boolean } | undefined>()
    const holdsBack = (entry: OutboxEntry) => {
      const id = outboxEntryId(entry)
      if (!isUndoing(id) && undosRef.current.get(id) === undosThen.get(id)) return forPro(entry)
      // Read again in a later round, as the Undo left it.
      tried.delete(keyOf(entry))
      return true
    }
    // By wine: what this send got into the account, which leaves the queue when it ends.
    const through = new Set<string>()
    let unanswered = false
    const waiting = () => stillWaiting(userId).filter((id) => !through.has(id))
    const arrived = (...ids: string[]) => {
      for (const id of ids) through.add(id)
      if (unanswered && isOpen()) unsentChanges.unansweredSoFar(userId, waiting())
    }
    const noteNoAnswer = (error: unknown): never => {
      if (error instanceof NoAnswerError && isOpen() && canTry()) {
        unanswered = true
        unsentChanges.unansweredSoFar(userId, waiting())
        sayRestoreWaits(userId, waiting())
      }
      throw error
    }
    // Again for what was queued while this ran.
    for (;;) {
      const queued = loadOutbox(userId).filter(
        (entry) => !tried.has(keyOf(entry)) && !isSentDirectly(userId, outboxEntryId(entry)) && !isUndoing(outboxEntryId(entry)),
      )
      if (queued.length === 0) return left
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return left
      for (const entry of queued) {
        tried.add(keyOf(entry))
        through.delete(outboxEntryId(entry))
      }
      undosThen = new Map(queued.map((entry) => [outboxEntryId(entry), undosRef.current.get(outboxEntryId(entry))]))
      const onItsWay = (...ids: string[]) => ids.forEach((id) => queueSendsRef.current.add(`${userId}:${id}`))
      const result = await flushOutbox(queued, {
        holdsBack,
        // Without an answer it ends and is tried again later: nothing else is sent while it is out (#580).
        upsert: async (wine, pref) => {
          sentAt = performance.now()
          onItsWay(wine.id)
          const saved = await still(() =>
            withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(userId, wine, pref ?? rankingPreference, { signal, waitAgain })),
          ).catch(noteNoAnswer)
          arrived(wine.id)
          await qualifyInvite(saved)
          return saved
        },
        upsertTogether: async (changes) => {
          onItsWay(...changes.map((change) => change.wine.id))
          const saved = await still(() =>
            withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWinesTogether(userId, changes, { signal, waitAgain })),
          ).catch(noteNoAnswer)
          arrived(...changes.map((change) => change.wine.id))
          const rated = saved.find((wine) => wine.status !== 'wishlist' && wine.rating > 0)
          if (rated) await qualifyInvite(rated)
          return saved
        },
        remove: async (id) => {
          onItsWay(id)
          await still(() => deleteWine(userId, id))
          arrived(id)
        },
        // A refusal nobody is there to be told about: asked again when the account is open.
        isTemporary: (error, entry) => !isOpen() || isTemporaryFailure(error) || hold(error, entry),
        // A photo too big for this connection is one too, and mustn't hold back the rest.
        mayBeThisChange: (error, entry) =>
          isOpen() &&
          (isNetworkError(error)
            ? error instanceof NoAnswerError && hasUnsentPhotos(entry)
            : mayBeThisChange(error) || hold(error, entry)),
      })
      // Keep anything queued while this ran, and whatever didn't go through.
      const sent = new Set(
        queued
          .filter((e) => !result.remaining.includes(e))
          .map(keyOf),
      )
      if (sent.size > 0) left = true
      saveOutbox(
        userId,
        loadOutbox(userId).filter((e) => !sent.has(keyOf(e))),
      )
      if (result.saved.length > 0) {
        // Changed again meanwhile: that change is still to be sent, and stays on screen.
        const changed = new Set(loadOutbox(userId).map(outboxEntryId))
        const savedById = new Map(result.saved.filter((s) => !changed.has(s.queuedId)).map((s) => [s.queuedId, s.wine]))
        setWines((prev) => {
          const next = prev.map((w) => savedById.get(w.id) ?? w)
          winesRef.current = next
          badgeCellarBaselineRef.current = next
          return next
        })
      }
      queueSettled(userId)
      if (result.rejected.length > 0) {
        const first = result.rejected[0]!.error
        // One message at a time, and this is the worse news.
        restoredRef.current = null
        showError(
          isFreeCellarFullError(first)
            ? "Some wines saved on this phone didn't fit in your free cellar, so they're not in your account."
            : "Some changes saved on this phone couldn't be saved to your account.",
          first,
        )
        // Show the account's copy again, with anything still queued on top.
        if (!cellarLoadingRef.current) retryCellar()
      }
      if (result.stopped) return left
    }
  }
  const flushCellarOutboxRef = useRef(flushCellarOutbox)
  flushCellarOutboxRef.current = flushCellarOutbox

  /** The "Had it again" message on screen, whose Undo takes that one back. */
  const pourToastRef = useRef<number | null>(null)
  /** When that message goes by itself. */
  const pourToastUntilRef = useRef(0)
  /** How much longer an Undo is on screen. */
  const undoUpFor = () => (pourToastRef.current === null ? 0 : Math.max(0, pourToastUntilRef.current - Date.now()))
  /** What an Undo says about its own sheet: "Undoing…", "Undone…". */
  const undoToastRef = useRef<number | null>(null)
  /** Goes up each time a details sheet goes, so what was about it is not said over another. */
  const sheetsGoneRef = useRef(0)
  /** What was said over a sheet goes with it. */
  function dropPourToasts() {
    sheetsGoneRef.current += 1
    if (pourToastRef.current !== null) dismissToast(pourToastRef.current)
    if (undoToastRef.current !== null) dismissToast(undoToastRef.current)
    pourToastRef.current = null
    undoToastRef.current = null
  }
  useEffect(() => {
    if (!formOpen) setFormOpenAt(undefined)
  }, [formOpen])
  /** Says it once no wine's Undo is on screen, so it never takes one away. */
  function sayAfterUndo(words: string, userId: string | undefined, ms?: number) {
    if (accountRef.current !== userId) return
    const left = undoUpFor()
    if (left === 0) return void showToast(words, 'error', ms)
    window.setTimeout(() => sayAfterUndo(words, userId, ms), left)
  }

  /** What one tap on "Had it again" did, for its Undo. */
  interface PourTap {
    wineId: string
    pourId: string
    /** The days of the pours before it. */
    before: (string | null)[]
    name: string
    userId: string | undefined
    /** A change to this wine was already waiting when it was tapped. */
    hadQueued: boolean
    logged: Wine
    /** False when the wine wasn't kept. */
    saving: Promise<boolean>
    undone?: boolean
  }
  /**
   * The last Undo of each wine. While it runs, nothing else sends or edits that wine:
   * a change to it waits in the queue, and Edit waits for the person (#1015). Never stored.
   */
  const undosRef = useRef(new Map<string, { running: boolean }>())
  function isUndoing(wineId: string): boolean {
    return undosRef.current.get(wineId)?.running === true
  }
  /** Says to wait, when it has to. */
  const waitToastRef = useRef<number | null>(null)
  function refusedForUndo(wineId: string): boolean {
    if (!isUndoing(wineId)) return false
    // Long, so it stays until what became of the Undo replaces it.
    waitToastRef.current = undoToastRef.current = showToast('Still undoing the last one. Try again in a moment.', 'info', LONG_TOAST_MS)
    return true
  }

  /** "Had it again" on the wine details: one more pour, dated today, without the form. */
  async function handlePourAgain(wine: Wine) {
    // Both would change the same dates, and the later one could bring back what the earlier took off.
    if (refusedForUndo(wine.id)) return
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const pourId = crypto.randomUUID()
    const next = applyCompositeRating({ ...wine, pours: [...normalizePours(wine.pours), { triedOn: today, id: pourId }] }, rankingPreference)
    const userId = accountRef.current
    const tap: PourTap = {
      wineId: wine.id,
      pourId,
      before: pourDays(wine.pours),
      name: wine.name,
      userId,
      hadQueued: userId !== undefined && isQueued(userId, wine.id),
      logged: next,
      saving: Promise.resolve(true),
    }
    const undo = { label: 'Undo', run: () => accountRef.current === userId && void undoPourAgain(tap) }
    // Offline it is short: the message stays ten seconds, and the line under it says the rest.
    const say = (where?: string) => {
      const logged = `${where === SAVED_ON_PHONE ? 'Saved on this phone' : 'Logged'}. You've had it ${timesTried(next)} times.`
      const words = where && where !== SAVED_ON_PHONE ? `${logged} ${where}` : logged
      pourToastUntilRef.current = Date.now() + ACTION_TOAST_MS
      return (pourToastRef.current = showToast(words, 'info', ACTION_TOAST_MS, undo))
    }
    let toast = 0
    /** Why it wasn't kept, when that was known at once: then it was never logged. */
    let notKept: string | undefined
    tap.saving = persistWine(
      next,
      (message) => {
        if (toast) sayAfterUndo(`${wine.name}: ${message}`, userId)
        else notKept = `${wine.name}: ${message}`
      },
      (message, error) => {
        console.warn(message, error)
        if (tap.undone) return
        // With Undo still there, unless it went since. Over another wine's Undo nothing is said:
        // the cellar's line says what hasn't reached the account.
        if (pourToastRef.current === toast) say(message)
        else if (undoUpFor() === 0) showError(message)
      },
    )
    if (notKept) return sayAfterUndo(notKept, userId)
    // Said at once: the count it changes can be below what shows, and a second tap would log a second date.
    hapticSuccess()
    toast = say(awayRef.current ? (needsProLinked(next, false) ? SAVED_UNTIL_PRO : SAVED_ON_PHONE) : undefined)
    if (await tap.saving) track({ name: 'pour_logged', props: { times: timesTried(next), source: 'details' } })
    else dismissToast(toast)
  }

  /** Takes a tap's date out of what waits on this phone for its wine, and off the screen. */
  function takeOffPhone({ userId, wineId, pourId, hadQueued, logged }: PourTap) {
    const without = (wine: Wine): Wine => ({ ...wine, pours: normalizePours(wine.pours).filter((pour) => pour.id !== pourId) })
    const waiting = userId ? loadOutbox(userId).find((entry) => outboxEntryId(entry) === wineId) : undefined
    if (userId && waiting?.op === 'upsert' && waiting.wine.pours?.some((pour) => pour.id === pourId)) {
      // Nothing but this tap waits: drop it, and the account's dates are never written over.
      if (!hadQueued && JSON.stringify(waiting.wine) === JSON.stringify(logged)) {
        saveOutbox(userId, loadOutbox(userId).filter((entry) => outboxEntryId(entry) !== wineId))
      } else saveOutbox(userId, queueUpsert(loadOutbox(userId), without(waiting.wine), waiting.pref, Date.now(), proRef.current))
    }
    const previous = winesRef.current
    const next = previous.map((wine) => (wine.id === wineId ? without(wine) : wine))
    setWines(next)
    winesRef.current = next
    if (cellarUnknownRef.current) return
    badgeCellarBaselineRef.current = next
    applyBadgeProgressChangeRef.current(buildBadgeInput(previous, badgeFriendCountRef.current), buildBadgeInput(next, friendCount))
  }

  /**
   * Takes a tap's date off the account, from the dates it has now, which may hold
   * some from another device. False when it can't: nothing was changed.
   */
  async function takeOffAccount(userId: string, { wineId, pourId, before }: PourTap): Promise<boolean> {
    // Once more when they change between the read and the write.
    for (let attempt = 0; attempt < 2; attempt++) {
      const stored = await readWinePours(userId, wineId)
      // Not in the account: fine if the wine still waits here to get there.
      if (!stored) return isQueued(userId, wineId)
      const rest = withoutPour(stored, pourId, before)
      if (!rest) return false
      if (rest.length === stored.length || (await replaceWinePours(userId, wineId, stored, rest))) return true
    }
    return false
  }

  async function undoPourAgain(tap: PourTap) {
    const { userId, wineId, pourId } = tap
    pourToastRef.current = null
    tap.undone = true
    const sheet = sheetsGoneRef.current
    const sameSheet = () => sheetsGoneRef.current === sheet
    const couldNot = () => {
      const words = (which: string) => `Couldn't undo that${which}. You can take the date off in Edit, under Had it again.`
      // Over its own sheet it goes with it: it must not stand over another wine.
      if (sameSheet()) undoToastRef.current = showToast(words(''), 'error', ACTION_TOAST_MS)
      else sayAfterUndo(words(` for “${tap.name}”`), userId, ACTION_TOAST_MS)
    }
    const undone = () => {
      const wine = winesRef.current.find((each) => each.id === wineId)
      if (!wine || !sameSheet()) return
      const times = timesTried(wine)
      const here = userId !== undefined && (awayRef.current !== null || navigator.onLine === false)
      undoToastRef.current = showToast(`Undone${here ? ' on this phone' : ''}. You've had it ${times === 1 ? 'once' : `${times} times`}.`)
    }
    const current = winesRef.current.find((each) => each.id === wineId)
    if (!current) return
    if (!userId) {
      // The cellar on this device is the only copy.
      const pours = withoutPour(normalizePours(current.pours), pourId, tap.before)
      if (!pours) return couldNot()
      const saving = persistWine({ ...current, pours })
      undone()
      await saving
      return
    }
    const undo = { running: true }
    undosRef.current.set(wineId, undo)
    try {
      // On its way, by itself or with the queue: what becomes of it decides. Another wine's send is not waited for.
      const onItsWay = () => isSentDirectly(userId, wineId) || queueSendsRef.current.has(`${userId}:${wineId}`)
      if (onItsWay()) {
        undoToastRef.current = showToast('Undoing…', 'info', LONG_TOAST_MS)
        while (onItsWay()) await new Promise((resolve) => window.setTimeout(resolve, 100))
        if (accountRef.current !== userId || !(await tap.saving)) return
      }
      if (!pourMayBeSent(pourId)) {
        takeOffPhone(tap)
        undone()
        return
      }
      if (awayRef.current !== null || navigator.onLine === false) return couldNot()
      if (sameSheet()) undoToastRef.current = showToast('Undoing…', 'info', LONG_TOAST_MS)
      const taken = await takeOffAccount(userId, tap)
      if (accountRef.current !== userId) return
      if (!taken) return couldNot()
      takeOffPhone(tap)
      undone()
      // A cellar on its way may have been read before the write.
      if (cellarLoadingRef.current) retryCellar()
    } catch (error) {
      console.warn("Couldn't undo", error)
      if (accountRef.current === userId) couldNot()
    } finally {
      undo.running = false
      // "Try again in a moment" is over, unless another wine's Undo still runs.
      if (waitToastRef.current !== null && ![...undosRef.current.values()].some((each) => each.running)) dismissToast(waitToastRef.current)
      sendSoon()
    }
  }

  async function handleToggleFavorite(wine: Wine) {
    const next = {
      ...wine,
      ratingBuyAgain: favoriteRatingValue(!isWineFavorite(wine)),
    }
    await persistWine(applyCompositeRating(next, rankingPreference))
    requestAnimationFrame(() => {
      document
        .getElementById(`wine-card-${wine.id}`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
  }

  /** Returns why the wine wasn't saved, when the form should stay open and say so. */
  async function handleSave(wine: Wine, meta: { labelScanned: boolean } = { labelScanned: false }) {
    const savingWishlist = wine.status === 'wishlist'
    const exists = wines.some((w) => w.id === wine.id)
    const wasWishlist = exists && wines.find((w) => w.id === wine.id)?.status === 'wishlist'

    if (savingWishlist) {
      if (!exists && !pro && wishlistCount(wines) >= FREE_WISHLIST_LIMIT) {
        openPaywall('wishlist_full')
        return
      }
    } else if (!exists && !canAddTriedWine(triedCount(wines), pro)) {
      openPaywall('cellar_full')
      return
    }

    const normalized = applyCompositeRating(
      { ...wine, status: savingWishlist ? 'wishlist' : 'tried' },
      rankingPreference,
    )
    const newTried = !savingWishlist && (!exists || wasWishlist)
    // A new bottle gets the rank reveal, which offers sharing, and so does one
    // saved without a score and rated later (#1118). Any other edit that takes
    // first place still offers the share card straight away.
    const showsRank = newTried || isFirstScore(wines, normalized, rankingPreference)
    const promptShare =
      !cellarUnknown && !savingWishlist && !showsRank && becameTopWine(wines, normalized, rankingPreference)
    const shareInput: ShareWineCardInput | null = promptShare
      ? { wine: normalized, score: normalized.rating }
      : null
    if (shareInput) topShareRef.current = shareInput
    const placement = showsRank && !cellarUnknown ? rankPlacement(wines, normalized, rankingPreference) : null
    // Taken before the wait: someone else may be signed in after it.
    const menuScan = menuScanSession(accountId)
    let notSaved: string | undefined
    const saved = await persistWine(normalized, (message) => (notSaved = message))
    if (!saved) {
      topShareRef.current = null
      // Still on the form, with all that was typed.
      if (notSaved) return notSaved
      setFormOpen(false)
      return
    }
    setFormOpen(false)
    menuScan.noteAdded(editing, normalized.id)
    if (shareInput || placement) hapticSuccess()
    else hapticTap()
    if (!exists || (wasWishlist && !savingWishlist)) {
      track({
        name: 'wine_added',
        props: {
          status: savingWishlist ? 'wishlist' : 'tried',
          tried_count: triedCount(wines) + (savingWishlist ? 0 : 1),
          rated: (normalized.rating ?? 0) > 0,
          pro,
          method: meta.labelScanned
            ? 'label_scan'
            : wasWishlist
              ? 'from_wishlist'
              : formMethodRef.current,
        },
      })
    }
    const nextList = wines.some((item) => item.id === normalized.id)
      ? wines.map((item) => (item.id === normalized.id ? normalized : item))
      : [...wines, normalized]
    const askForReview = () =>
      void maybeRequestStoreReview({
        ratedCount: triedCount(nextList),
        journeyCompleted: false,
      })
    // The same reminder a one-tap save from a menu sets.
    if (savingWishlist && !exists && formMethodRef.current === 'menu') void remindHowWasIt(normalized)
    if (shareInput) {
      setTopShare(shareInput)
    } else if (placement) {
      pendingReviewRef.current = askForReview
      setRankReveal({ wine: normalized, placement })
      revealInCellar(normalized)
    } else if (newTried && cellarUnknown) {
      revealInCellar(normalized)
    } else if (!savingWishlist) {
      window.setTimeout(() => {
        if (topShareRef.current) return
        askForReview()
      }, 900)
    }
    setEditing(null)
    setFormCreate(false)
    if (!savingWishlist && wasWishlist) {
      setCellarSegment('tried')
    }
  }

  /** Show the cellar behind the reveal, with the new card in view. */
  function revealInCellar(wine: Wine) {
    // Added from scan results: the Add tab goes back to that card.
    if (viewRef.current === 'scan' && contentRef.current) tabScrollRef.current.scan = contentRef.current.scrollTop
    setFriendView(null)
    setView('cellar')
    setCellarSegment('tried')
    window.setTimeout(() => {
      const card = document.getElementById(`wine-card-${wine.id}`)
      if (!card) return
      card.scrollIntoView({ behavior: 'smooth', block: 'center' })
      card.classList.add('just-added')
      window.setTimeout(() => card.classList.remove('just-added'), 2400)
    }, 120)
  }

  function closeRankReveal() {
    setRankReveal(null)
    const review = pendingReviewRef.current
    pendingReviewRef.current = null
    if (review) window.setTimeout(review, 600)
  }

  async function handleSaveWishlistFromMenu(wine: WineDraft) {
    if (!pro) {
      openPaywall('wishlist_from_menu')
      return
    }
    if (isWishlistDuplicate(wines, wine)) return
    if (!hasType(wine)) {
      openMenuWishlistDraft(wine)
      return
    }
    const normalized = applyCompositeRating({ ...wine, status: 'wishlist' }, rankingPreference)
    if (await persistWine(normalized)) {
      trackWishlistAdd(normalized, 'menu')
      void remindHowWasIt(normalized)
    }
  }

  /** "How was it?" the next morning, unless switched off in Notifications. */
  async function remindHowWasIt(wine: Wine) {
    if (cloudUser?.id && accountOnlineRef.current) {
      const prefs = await fetchPushNotificationPrefs(cloudUser.id).catch(() => null)
      if (prefs && (!prefs.enabled || !prefs.how_was_it)) return
    }
    await scheduleHowWasIt({ id: wine.id, name: wine.name })
  }

  function trackWishlistAdd(wine: Wine, method: WineAddMethod) {
    track({
      name: 'wine_added',
      props: {
        status: 'wishlist',
        tried_count: triedCount(wines),
        rated: (wine.rating ?? 0) > 0,
        pro,
        method,
      },
    })
  }

  async function handleSaveWishlistFromFriend(wine: Wine, friendName: string) {
    if (isWishlistDuplicate(wines, wine)) return
    if (!pro && wishlistCount(wines) >= FREE_WISHLIST_LIMIT) {
      openPaywall('wishlist_full')
      return
    }
    const key = wishlistIdentityKey(wine)
    setSavingFriendWishlistKey(key)
    try {
      const stub = friendWineToWishlist(wine, friendName)
      const normalized = applyCompositeRating(stub, rankingPreference)
      if (await persistWine(normalized)) trackWishlistAdd(normalized, 'friend')
    } finally {
      setSavingFriendWishlistKey(null)
    }
  }

  async function handleDelete(wine: Wine) {
    const label = wine.status === 'wishlist' ? 'want-to-try list' : 'cellar'
    const ok = await askConfirm({
      title: `Remove “${wine.name}”?`,
      message: `It comes off your ${label}.`,
      confirmLabel: 'Remove',
      destructive: true,
    })
    if (!ok) return
    // Queued first: with no room on the phone for the removal, the wine stays on screen.
    const queued = cloudUser !== null && mustQueue(wine.id)
    if (cloudUser && queued && !saveOutbox(cloudUser.id, queueDelete(loadOutbox(cloudUser.id), wine.id))) {
      return showError(failureMessage("Couldn't remove that.", undefined))
    }
    setWines((prev) => prev.filter((w) => w.id !== wine.id))
    noRoomRef.current.delete(wine.id)
    if (cloudUser) {
      // Got in with an upload that was cut short: the next try doesn't bring it back.
      const held = heldWines(cloudUser.id)
      if (held.some((each) => each.id === wine.id)) holdWines(cloudUser.id, held.filter((each) => each.id !== wine.id))
    }
    if (cloudUser && queued) {
      if (awayRef.current) showToast(REMOVED_ON_PHONE)
      else sendSoon()
    } else if (cloudUser) {
      // Kept on the phone while it is on its way, as a save is (#658).
      const heldAt = Date.now()
      holdDelete(cloudUser.id, wine.id, heldAt)
      try {
        await sendDirect(cloudUser.id, wine.id, async () => {
          await deleteWine(cloudUser.id, wine.id)
          letGo(cloudUser.id, wine.id, heldAt)
        })
        sendSoon()
      } catch (e) {
        letGo(cloudUser.id, wine.id, heldAt)
        // Added again while this was on its way: that one counts.
        if (isQueued(cloudUser.id, wine.id)) return sendSoon()
        saveOutbox(cloudUser.id, queueDelete(loadOutbox(cloudUser.id), wine.id))
        if (accountRef.current !== cloudUser.id) return
        noteDirectFailure(cloudUser.id, [wine.id])
        showError(
          isNetworkError(e) && !canTry()
            ? REMOVED_ON_PHONE
            : "Removed on this phone. It's still in your account, so Decanti will try again.",
          e,
        )
      }
    }
  }

  function handleExport() {
    if (!pro) {
      openPaywall('export')
      return
    }
    const blob = new Blob([JSON.stringify(wines, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `decanti-export-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function openHistoryImport(source: 'settings' | 'empty_cellar' | 'shared_file') {
    track({ name: 'history_import_opened', props: { source } })
    setHistoryImportOpen(true)
  }

  /**
   * "Go Pro" on the import. The wines picked with it are held before the Pro sheet opens, so they go in
   * whatever happens to the app during the purchase (#877). `picked` is null when they wait already.
   */
  function goProFromImport(picked: { wines: Wine[]; source: ImportSource } | null): { kept: boolean; added: string[] } {
    let held = { kept: true, added: [] as string[] }
    if (cloudUser && configured) {
      if (picked) {
        const { wines: all, added } = mergeHeld(heldWines(cloudUser.id), picked.wines, picked.source)
        held = { kept: holdWines(cloudUser.id, all), added }
      }
      setImportArrival({ state: 'asked' })
    } else closeHistoryImport()
    openPaywall('history_import')
    return held
  }

  /** "Choose a different file": what "Go Pro" held from this one goes, unless its payment still waits for approval. */
  function dropPickedImport(added: string[]) {
    setImportArrival(null)
    if (!cloudUser || added.length === 0 || purchasePending()) return
    const dropped = new Set(added)
    holdWines(cloudUser.id, heldWines(cloudUser.id).filter((wine) => !dropped.has(wine.id)))
  }

  /** Try again, for wines the phone couldn't keep. */
  async function retryImportArrival() {
    setImportArrival({ state: 'sending' })
    if (unlinkedRef.current) await linkPro()
    await uploadHeldBackWines()
  }

  /** Save wines brought in from Vivino, CellarTracker or a spreadsheet. */
  const [sharingTopList, setSharingTopList] = useState(false)
  async function handleShareTopList() {
    if (sharingTopList) return
    const entries = topListEntries(wines, rankingPreference)
    if (entries.length < TOP_LIST_MIN) return
    if (cloudUser && refuseWithoutConnection()) return
    setSharingTopList(true)
    try {
      const result = await shareTopList(topListTitle(profile?.displayName, entries.length), entries)
      if (result === 'copied') showToast('Copied your top list.')
      if (result !== 'cancelled') track({ name: 'top_list_shared', props: { count: entries.length, linked: Boolean(cloudUser) } })
    } catch (err) {
      console.error(err)
      showError('Your list didn’t share. Try again.')
    } finally {
      setSharingTopList(false)
    }
  }

  /** "Pick 3 wines you've loved": add the picks as tried wines in one go. */
  async function handleLovedWines(picks: Wine[]) {
    const prepared = picks.map((wine) => applyCompositeRating(wine, rankingPreference))
    let saved = prepared
    if (cloudUser && awayRef.current) queueChange(cloudUser.id, ...prepared)
    else if (cloudUser) {
      const sentAt = performance.now()
      const madeUnderPro = proRef.current
      try {
        saved = await bulkUpsertWines(cloudUser.id, prepared, rankingPreference)
        sendSoon()
      } catch (error) {
        if (!isFreeCellarFullError(error)) {
          console.error(error)
          throw new Error('Those wines didn’t save. Check your connection and try again.')
        }
        if (!keepTogetherForPro(cloudUser.id, prepared, error, sentAt, madeUnderPro)) {
          noteProRefused(cloudUser.id, sentAt)
          throw new Error('Your free cellar is full.')
        }
        if (accountRef.current !== cloudUser.id) return
      }
    }
    const savedIds = new Set(saved.map((wine) => wine.id))
    setWines((current) => [...current.filter((wine) => !savedIds.has(wine.id)), ...saved])
    setLovedWinesOpen(false)
    track({ name: 'loved_wines_added', props: { count: saved.length, signed_in: Boolean(cloudUser) } })
  }

  /** `kept`: the phone holds the ones that didn't fit. */
  async function handleHistoryImport(now: Wine[], later: Wine[], preview: ImportPreview): Promise<{ kept: boolean; unrated: number }> {
    const userId = cloudUser?.id ?? ''
    importsSavingRef.current.add(userId)
    let imported: Wine[] = []
    try {
      // The same wines may be on their way from an earlier "Go Pro".
      const arrived = (await heldUploadsRef.current.get(userId)) ?? []
      const fresh = (wines: Wine[]) => stillNew(wines, arrived, new Set())
      const result = await saveHistoryImport(fresh(now), fresh(later), preview)
      imported = result.imported
      return { kept: result.kept, unrated: imported.filter(isUnrated).length }
    } finally {
      importsSavingRef.current.delete(userId)
      // Pro came while these were being saved.
      if (proRef.current) void uploadHeldBackWines(imported)
    }
  }

  async function saveHistoryImport(now: Wine[], later: Wine[], preview: ImportPreview): Promise<{ kept: boolean; imported: Wine[] }> {
    let kept = true
    // A wine that waits with a score goes in where the file has it without one (#939).
    const going = cloudUser ? takeWaiting(heldWines(cloudUser.id), now).now : now
    const prepared = going.map((wine) => applyCompositeRating(wine, rankingPreference))
    let saved = prepared
    if (cloudUser) {
      if (awayRef.current) {
        // A waiting wine stays waiting until the queue has it with its score (#1024) and its photos (#1026).
        if (!queueWhole(cloudUser.id, prepared)) throw new Error('This phone has no room to keep them.')
      } else if (prepared.length > 0) {
        const sentAt = performance.now()
        const madeUnderPro = proRef.current
        try {
          saved = await bulkUpsertWines(cloudUser.id, prepared, rankingPreference)
          sendSoon()
        } catch (error) {
          if (!isFreeCellarFullError(error)) throw error
          if (!keepTogetherForPro(cloudUser.id, prepared, error, sentAt, madeUnderPro)) {
            noteProRefused(cloudUser.id, sentAt)
            throw new Error('Your free cellar is full.')
          }
          if (accountRef.current !== cloudUser.id) return { kept, imported: [] }
        }
      }
      // The ones that just went in may have been held from an earlier try.
      const held = heldWines(cloudUser.id)
      if (held.length > 0 || later.length > 0) kept = holdWines(cloudUser.id, mergeHeld(takeWaiting(held, now).left, setApart(later, going)).wines)
    }
    if (saved.length > 0) {
      const savedIds = new Set(saved.map((wine) => wine.id))
      setWines((current) => [...current.filter((wine) => !savedIds.has(wine.id)), ...saved])
    }
    const completed = importCompleted(preview.source, saved.length, kept ? later.length : 0, pro)
    if (completed) track({ name: 'history_import_completed', props: completed })
    return { kept, imported: saved }
  }

  function handleImportClick() {
    if (!pro) {
      openPaywall('import')
      return
    }
    importInputRef.current?.click()
  }

  /**
   * What a Decanti file brought waits in the phone's queue from the start, so it survives a bad connection,
   * and whatever changes meanwhile comes after it. Nothing else of the cellar is sent (#663).
   */
  async function handleImportFile(file: File) {
    const userId = cloudUser?.id
    let brought: Wine[]
    try {
      brought = parseDecantiExport(await file.text())
    } catch {
      showError("That file doesn't look like a Decanti export.")
      return
    }
    if (accountRef.current !== userId || brought.length === 0) return
    // An id of its own from the start: sent twice, the wine is still in the account once.
    brought = brought.map((wine) => applyCompositeRating(userId ? ensureWineId(wine) : wine, rankingPreference))
    const noRoom = userId ? queueWhatFits(userId, brought, rankingPreference, Date.now(), proRef.current) : []
    const byId = new Map(winesRef.current.map((wine) => [wine.id, wine]))
    for (const wine of brought) if (!noRoom.includes(wine)) byId.set(wine.id, wine)
    const next = [...byId.values()]
    setWines(next)
    winesRef.current = next
    if (!userId) return
    if (canTry()) restoredRef.current = { userId, ids: new Set(brought.filter((wine) => !noRoom.includes(wine)).map((wine) => wine.id)) }
    sendSoon()
    if (noRoom.length > 0) await importWithoutRoom(userId, noRoom)
  }

  /** Wines from a file that don't fit in the queue, by id, until each is sent. One the person changes meanwhile is left out. */
  const noRoomRef = useRef(new Map<string, Wine>())
  /** Sent from memory, photos included, and shown only once the account has them, so none is on screen that could be lost. */
  async function importWithoutRoom(userId: string, noRoom: Wine[]) {
    for (const wine of noRoom) noRoomRef.current.set(wine.id, wine)
    const wasShown = new Set(winesRef.current.map((wine) => wine.id))
    const restored = new Set<Wine>()
    let failure: unknown = null
    for (const wine of noRoom) {
      // An older change to it goes first.
      await flushingOutboxRef.current.get(userId)
      while (isUndoing(wine.id)) await new Promise((resolve) => window.setTimeout(resolve, 100))
      if (accountRef.current !== userId) return
      if (awayRef.current) break
      // Changed or removed meanwhile, or an older change to it still waits: the others can go.
      if (noRoomRef.current.get(wine.id) !== wine || isQueued(userId, wine.id) || isSentDirectly(userId, wine.id)) continue
      try {
        const saved = await sendDirect(userId, wine.id, async () => {
          const sent = await withTimeLimit(SAVE_WAIT_MS, (signal, waitAgain) => upsertWine(userId, wine, rankingPreference, { signal, waitAgain }))
          keepFilePhotos(userId, wine, sent)
          return sent
        })
        if (accountRef.current !== userId) return
        restored.add(wine)
        // Changed or removed while it was on its way: that change stays on screen, and goes up next.
        if (isQueued(userId, wine.id)) sendSoon()
        else setWines((current) => (current.some((w) => w.id === wine.id) ? current.map((w) => (w.id === wine.id ? saved : w)) : [...current, saved]))
        // A cellar asked for before this one landed comes without it.
        if (cellarLoadingRef.current) retryCellar()
        void qualifyInvite(saved)
      } catch (error) {
        if (accountRef.current !== userId) return
        failure ??= error
        if (isTemporaryFailure(error) && !mayBeThisChange(error)) break
      }
    }
    for (const wine of noRoom) if (noRoomRef.current.get(wine.id) === wine) noRoomRef.current.delete(wine.id)
    sendSoon()
    // One the person removed meanwhile is no loss.
    const missing = noRoom.filter((wine) => !restored.has(wine) && (!wasShown.has(wine.id) || winesRef.current.some((w) => w.id === wine.id))).length
    if (missing === 0) return
    const action = missing === 1 ? "1 wine from the file wasn't restored." : `${missing} wines from the file weren't restored.`
    // "When you're back online" is only for a phone that isn't.
    showError(failureMessage(action, canTry() ? null : new TypeError('Failed to fetch')), failure ?? undefined)
  }
  /** Changed while the file's version was on its way: the change stands, and the photos that came with the file stay with it. */
  function keepFilePhotos(userId: string, wine: Wine, sent: Wine) {
    const queue = loadOutbox(userId)
    const changed = queue.find((entry) => outboxEntryId(entry) === wine.id)
    if (changed?.op !== 'upsert') return
    const had = new Set(wine.photos)
    const uploaded = (sent.photos ?? []).filter((url) => !had.has(url))
    if (uploaded.length === 0) return
    const withPhotos = (w: Wine): Wine => ({ ...w, photos: normalizeWinePhotos([...uploaded, ...(w.photos ?? [])]) })
    saveOutbox(userId, queue.map((entry) => (entry === changed ? { ...changed, wine: withPhotos(changed.wine) } : entry)))
    if (accountRef.current === userId) setWines((current) => current.map((w) => (w.id === wine.id ? withPhotos(w) : w)))
  }

  async function viewFriendCellar(
    friendId: string,
    friendName: string,
    avatarUrl?: string,
    focusWineId?: string,
  ) {
    if (refuseWithoutConnection()) return
    setFriendCellarLoading(true)
    try {
      const [list, journeyMap] = await Promise.all([
        fetchWines(friendId),
        fetchCompletedJourneysForUsers([friendId]),
      ])
      setFriendWines(list)
      setFriendCompletedJourneys(journeyMap.get(friendId) ?? new Set())
      pushPage(() => {
        setFriendView({ id: friendId, name: friendName, avatarUrl, focusWineId })
        setView('friends')
      })
    } catch (e) {
      showError(failureMessage("Couldn't load their cellar.", e), e)
    } finally {
      setFriendCellarLoading(false)
    }
  }

  // Signing out keeps unsent changes on the phone, for when this account signs in again (#452).
  async function askToSignOut(notice?: string, accountDeleted?: boolean) {
    const unsent = cloudUser ? loadOutbox(cloudUser.id).length : 0
    if (unsent > 0 && !(await askConfirm(unsentChangesQuestion(unsent)))) return
    await signOut(notice, accountDeleted)
  }

  const [retrying, setRetrying] = useState(false)
  async function retryLoad() {
    if (!away) {
      retryCellar()
      retryProfile()
      return
    }
    setRetrying(true)
    await retryAccount().finally(() => setRetrying(false))
  }

  const [leaving, setLeaving] = useState(false)
  async function switchAccount() {
    await leaveSavedAccount(() => setLeaving(true)).finally(() => setLeaving(false))
  }

  // The server ended the session: the welcome screen, once nothing is open that would be lost.
  useEffect(() => {
    if (!accountEnded) return
    const look = () => {
      if (!document.querySelector('[aria-modal="true"], .modal-backdrop, .year-recap')) leaveEndedAccount()
    }
    const watcher = new MutationObserver(look)
    watcher.observe(document.body, { childList: true, subtree: true })
    look()
    return () => watcher.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountEnded])

  // A reset link that failed says so here too; the welcome screen has its own place for it.
  const appOpen = !authLoading && Boolean(user)
  useEffect(() => {
    if (!appOpen || !resetLinkError) return
    showError(resetLinkError.replace(' Ask for a new link below.', ''))
    clearResetLinkError()
  }, [appOpen, resetLinkError, clearResetLinkError])

  // A file still waiting when a session ends was for the one who was in. A guest who signs in
  // to another account is the same person (#940).
  const sharedFileOwnerRef = useRef<{ id: string; guest: boolean } | null>(null)
  useLayoutEffect(() => {
    const was = sharedFileOwnerRef.current
    sharedFileOwnerRef.current = user ? { id: user.id, guest: isGuest } : null
    if (was && was.id !== user?.id && !(was.guest && user)) dropSharedFile()
  }, [user, isGuest])

  // A file another app shared waits until the person is in and nothing is open that it could cover (#940).
  const sharedFile = useSharedFile()
  const screenClear = useScreenClear(sharedFile !== null)
  const noAccountNeeded = offlineMode || !configured
  const sharedFileStep = sharedFileInApp({
    launched: launchComplete,
    account: authLoading ? 'loading' : noAccountNeeded ? 'in' : !user ? 'out' : passwordRecovery || passwordPending ? 'password' : 'in',
    held: updateRequired || accountEnded,
    importOpen: historyImportOpen,
    screen: formOpen || lovedWinesOpen || paywallSource || deletingAccount ? 'covered' : screenClear,
    cellarSettled: !cellarPending,
  })
  useEffect(() => {
    if (!sharedFile) return
    if (sharedFileStep === 'say') saySharedFileWaits(sharedFile)
    // Right now too: what opened in this same update isn't in `screenClear` yet, such as
    // "Bring your wines with you?" when the cellar arrives. That says so next.
    else if (sharedFileStep === 'open' && !somethingOpen()) {
      unsaySharedFileWaits()
      openHistoryImport('shared_file')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedFile, sharedFileStep])

  if (configured && authLoading) {
    return (
      <div className="auth-screen">
        <p className="auth-tagline">Loading…</p>
      </div>
    )
  }

  if (configured && !offlineMode && !user) {
    return <AuthScreen />
  }

  if (configured && !offlineMode && (passwordRecovery || passwordPending)) {
    return <NewPasswordScreen />
  }

  const socialHidden = cantConnect && (away !== null || socialSeenRef.current !== cloudUser?.id)
  if (view === 'friends' && !friendView && cloudUser && !cantConnect) socialSeenRef.current = cloudUser.id
  else if (view !== 'friends' || friendView) socialSeenRef.current = null

  const activeGuide = guideOpen ? USER_GUIDE_STEPS[guideStep] : undefined

  return (
    <div className="app">
      <header className="header">
        <div className={`header-inner${navBack ? ' is-pushed' : ''}`}>
          {navBack ? (
            <BackButton label={navBack.label} onClick={navBack.onClick} dragTarget={() => contentRef.current} />
          ) : (
            <button
              type="button"
              className={`header-profile${view === 'profile' ? ' active' : ''}`}
              aria-label="Profile"
              aria-current={view === 'profile' ? 'page' : undefined}
              onClick={openProfile}
            >
              <Avatar
                displayName={headerProfileLabel}
                email={profile?.email ?? cloudUser?.email}
                avatarUrl={profile?.avatarUrl}
                seed={profile?.id ?? cloudUser?.id}
                size="sm"
              />
            </button>
          )}
          <h1 ref={headerTitleRef} className="header-page-title">{headerPageTitle}</h1>
          <div className="header-actions">
            {/* Two weeks or more; the profile it opens has the weeks themselves. */}
            {view === 'cellar' && !noCopy && rhythm.weeks >= 2 && (
              <button
                type="button"
                className="header-streak"
                onClick={openProfile}
                aria-label={`${rhythm.weeks}-week streak${rhythm.atRisk && !rhythm.activeThisWeek ? ', due this week' : ''}`}
              >
                <strong>{rhythm.weeks} wk</strong>
                <span>streak</span>
              </button>
            )}
            {cloudUser && !isGuest && view === 'friends' && !friendView && (
              <NotificationsBell
                enabled
                cantConnect={cantConnect}
                userId={cloudUser.id}
                onNavigateFriends={(tab) => {
                  setFriendView(null)
                  setView('friends')
                  setFriendsRequestedTab(tab)
                }}
                onFriendshipsChanged={() => setFriendsRefreshToken((n) => n + 1)}
              />
            )}
          </div>
        </div>
      </header>

      <main ref={contentRef} className="content">
        <Suspense fallback={<ViewLoading />}>
        {referralNotice && (
          <div className="referral-notice" role="status">
            <p>{referralNotice}</p>
            <button type="button" className="btn ghost small" onClick={() => setReferralNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {(cellarLoading || friendCellarLoading) && (
          <p className="visually-hidden" role="status">
            Loading your cellar…
          </p>
        )}

        <UnsentStatus count={unsentShown} forPro={unsentForPro} />

        {view === 'profile' || view === 'more' ? (
          <ProfileScreen
            surface={view}
            passportOpen={passportPushed}
            onOpenPassport={openPassport}
            onLogWine={() => startAddWine('tried', false)}
            profileLoaded={profileReady}
            // While the store is still asked, badges and journeys aren't synced: any level would be a low one.
            levelKnown={profileLoaded}
            onDeleteArmedChange={setDeletingAccount}
            settingsSection={profileSettingsSection}
            onSettingsSectionChange={changeSettingsSection}
            // Never the last account's, which is still held right after a sign-in (#564).
            profile={ownProfile}
            email={cloudUser?.email}
            signedIn={Boolean(cloudUser)}
            userId={cloudUser?.id}
            offlineMode={offlineMode}
            cloudConfigured={configured}
            pro={pro}
            wineCount={noCopy ? null : triedCount(wines)}
            wines={wines}
            noCopy={noCopy}
            completedJourneys={completedJourneys}
            rankingPreference={rankingPreference}
            highlightSubscription={accountHighlight}
            onProfileSaved={handleProfileSaved}
            nameLoad={nameLoad(profileRead, accountId, nameRetryFor === accountId)}
            onRetryName={retryName}
            onRankingPreferenceSaved={(preference) => applyRankingPreference(preference, 'settings')}
            onProUnlocked={handleProUnlocked}
            unlinked={unlinked}
            onLinkPro={linkPro}
            away={away !== null}
            onSignOut={(notice, accountDeleted) => askToSignOut(notice, accountDeleted)}
            deleteLogin={deleteLoginOf(cloudUser)}
            onSignIn={() => exitOffline()}
            guest={isGuest}
            onSaveAccount={() => openSaveAccount('Add a login so your cellar is safe if you lose or replace this phone.')}
            onReplayGuide={cloudUser ? replayUserGuide : undefined}
            tastePrior={tastePrior}
            onTakeTasteQuiz={openTasteQuiz}
            yearRecap={yearRecapReady ? { year: recapYear, soFar: isYearSoFar(recapYear) } : null}
            onOpenYearRecap={() => openYearRecap('profile')}
            namePrompt={namePrompt}
            choosingName={nameEdit !== null}
            onExport={handleExport}
            onImport={handleImportClick}
            onImportHistory={() => openHistoryImport('settings')}
            onUpgrade={() => openPaywall('settings')}
            onViewFriendCellar={(id, name, avatarUrl) => {
              void viewFriendCellar(id, name, avatarUrl)
            }}
          />
        ) : view === 'friends' ? (
          cloudUser && friendView ? (
            <FriendCellarView
              displayName={friendView.name}
              avatarUrl={friendView.avatarUrl}
              userId={friendView.id}
              wines={friendWines}
              highlightWineId={friendView.focusWineId}
              friendNameById={friendNameById}
              rankingPreference={rankingPreference}
              shareAttribution={`From ${possessive(friendView.name)} cellar`}
              onSaveToWishlist={(wine) => handleSaveWishlistFromFriend(wine, friendView.name)}
              completedJourneys={friendCompletedJourneys}
              isWishlistSaved={(wine) => isWishlistDuplicate(wines, wine)}
              wishlistSavingKey={savingFriendWishlistKey}
              viewerWines={wines}
              viewer={socialViewer}
              isInCellar={wineIsInCellar}
              canModerate
              onBlocked={() => {
                friendCircle.drop(cloudUser.id, friendView.id)
                requestNotificationsRefresh()
                setFriendView(null)
              }}
            />
          ) : cloudUser && isGuest && emailCode ? (
            <GuestSaveCard variant="code" place="social" email={emailCode.email} onEnter={() => openSaveAccount(GUEST_CELLAR_REASON)} />
          ) : cloudUser && isGuest ? (
            <GuestSaveCard
              variant="social"
              onSave={() => openSaveAccount('Friends find you by your account, so save it before you add anyone.')}
            />
          ) : cloudUser ? (
            <>
            {socialHidden && <NeedsConnection title="Social" message="Connect to the internet to see your friends and what they're drinking." onRetry={() => void retryLoad()} />}
            {/* Already open, it stays behind the message, with whatever was being typed. */}
            {(!socialHidden || socialSeenRef.current === cloudUser.id) && <div hidden={socialHidden}>
            {namePrompt}
            <FriendsPanel
              userId={cloudUser.id}
              refreshToken={friendsRefreshToken}
              rankingPreference={rankingPreference}
              inviteCode={profile?.referralCode}
              qualifiedReferralCount={profile?.qualifiedReferralCount ?? 0}
              onViewCellar={viewFriendCellar}
              onSaveToWishlist={handleSaveWishlistFromFriend}
              onAddToCellar={(wine) => openTriedDraft(friendWineToTriedDraft(wine), 'friend')}
              isInCellar={wineIsInCellar}
              viewerWines={wines}
              viewer={socialViewer}
              friendWines={friendRatedWines}
              isWishlistSaved={(wine) => isWishlistDuplicate(wines, wine)}
              savingWishlistKey={savingFriendWishlistKey}
              onFriendshipsChanged={handleFriendshipsChanged}
              startFriendsRead={friendCircle.startRead}
              onFriendGone={friendCircle.drop}
              goneFriends={goneFriends}
              onFriendList={friendCircle.onList}
              requestedTab={friendsRequestedTab}
              onRequestedTabHandled={() => setFriendsRequestedTab(null)}
            />
            </div>}
            </>
          ) : (
            <section className="empty">
              <h2>Social</h2>
              <p>Sign in to see what friends are drinking, and save a bottle onto your want-to-try list.</p>
            </section>
          )
        ) : view === 'scan' ? (
          // Results belong to one person: another account starts without them (#569). They are held in menuScanSession.
          <ScanHub
            key={accountId ?? 'device'}
            wines={cellarTried}
            cellarSource={cellarSource}
            wishlist={cellarWishlist}
            rankingPreference={rankingPreference}
            pro={pro}
            signedIn={Boolean(cloudUser)}
            userId={cloudUser?.id}
            cloudConfigured={configured}
            onUpgrade={(source) => openPaywall(source ?? 'menu_scan')}
            onProRefused={(sentAt) => cloudUser && noteProRefused(cloudUser.id, sentAt)}
            onLinkPro={linkPro}
            onScanBottle={() => startAddWine('wishlist', true)}
            onSaveWishlist={handleSaveWishlistFromMenu}
            onAddToCellar={(wine) => openTriedDraft(wine, 'menu')}
            onAddWine={(destination, label) => startAddWine(destination, label ?? false)}
            cellarFull={atFreeLimit}
            wishlistFull={atWishlistLimit}
            tastePrior={tastePrior}
            onTakeTasteQuiz={() => setTasteQuiz({ retake: false, fromResults: true })}
            friendWines={friendRatedWines}
          />
        ) : view === 'insights' && noCopy ? (
          <NeedsConnection title="Stats" message={NO_COPY} onRetry={() => void retryLoad()} />
        ) : view === 'insights' ? (
          pro ? (
            <Insights wines={cellarTried} rankingPreference={rankingPreference} onLogWine={goToAddTab} />
          ) : (
            <StatsTeaser
              wines={cellarTried}
              rankingPreference={rankingPreference}
              onUpgrade={() => openPaywall('insights')}
              onLogWine={goToAddTab}
            />
          )
        ) : (
          <>
            {cellarLoadFailed && (
              <LoadError
                className="cellar-load-error"
                forPage
                message={
                  noCopy
                    ? NO_COPY
                    : cellarLoadFailed === 'offline'
                    ? "You're offline. Showing the wines saved on this phone."
                    : "Couldn't reach your account. Showing the wines saved on this phone."
                }
                onRetry={() => void retryLoad()}
                retryLabel={retrying ? 'Trying…' : undefined}
                busy={retrying || leaving}
                extra={
                  away && canLeave && !accountEnded
                    ? { label: leaving ? 'Connecting…' : 'Use another account', onClick: () => void switchAccount() }
                    : undefined
                }
              />
            )}
            {unsentShown > 0 && (
              <UnsentChanges count={unsentShown} forPro={unsentForPro} busy={resendingFor === accountId} onRetry={() => void resendUnsent()} />
            )}
            <section className="cellar-segment" aria-label="Cellar view">
              <button
                type="button"
                className={`cellar-segment-btn ${cellarSegment === 'tried' ? 'active' : ''}${activeGuide?.segment === 'tried' ? ' tour-target' : ''}`}
                onClick={showTried}
              >
                Tried{noCopy ? '' : ` (${cellarTried.length})`}
              </button>
              <button
                type="button"
                className={`cellar-segment-btn ${cellarSegment === 'wishlist' ? 'active' : ''}${activeGuide?.segment === 'wishlist' ? ' tour-target' : ''}`}
                onClick={showWantToTry}
              >
                Want to try{noCopy ? '' : ` (${cellarWishlist.length})`}
              </button>
            </section>

            {/* Nearly full, it goes above the list; until then it is at the list's end. */}
            {cellarSegment === 'tried' && !noCopy && nearFreeLimit && <FreeWinesUsed count={cellarTried.length} onClick={() => openPaywall('cellar_counter')} />}

            {cellarPromo === 'limit' && (
              <div className="limit-banner">
                <span>You&apos;ve used all {FREE_WINE_LIMIT} free wines.</span>
                <button className="btn primary small" onClick={() => openPaywall('cellar_limit_banner')}>
                  Upgrade
                </button>
              </div>
            )}

            {cellarPromo === 'code' && emailCode && (
              <GuestSaveCard variant="code" place="cellar" email={emailCode.email} onEnter={() => openSaveAccount(GUEST_CELLAR_REASON)} />
            )}

            {cellarPromo === 'recap' && (
              <YearRecapEntry
                year={recapYear}
                soFar={isYearSoFar(recapYear)}
                onOpen={() => openYearRecap('cellar_banner')}
                onDismiss={() => {
                  dismissRecapBanner(recapYear)
                  setRecapBannerDismissed(true)
                }}
              />
            )}

            {cellarPromo === 'guest' && (
              <GuestSaveCard
                variant="cellar"
                count={cellarTried.length}
                onSave={() => openSaveAccount(GUEST_CELLAR_REASON)}
                onDismiss={() => {
                  dismissGuestNudge(cellarTried.length)
                  setGuestNudgeTick((n) => n + 1)
                }}
              />
            )}

            {cellarPromo === 'quiz' && (
              <TasteQuizPrompt onStart={openTasteQuiz} onDismiss={dismissTasteQuizPrompt} />
            )}

            {cellarSegment === 'wishlist' && atWishlistLimit && (
              <div className="limit-banner">
                <span>You&apos;ve used all {FREE_WISHLIST_LIMIT} free want-to-try spots.</span>
                <button className="btn primary small" onClick={() => openPaywall('wishlist_limit_banner')}>
                  Upgrade
                </button>
              </div>
            )}

            <div ref={listStartRef} />
            {cellarBarShown && (
              <CellarFilterBar
                search={search}
                onSearchChange={setSearch}
                sortKey={effectiveSort}
                sortOptions={cellarSortOptions}
                onSortChange={pickSort}
                filters={cellarFilters}
                onFiltersChange={changeFilters}
                tagOptions={cellarSegment === 'tried' ? cellarTagFilters : []}
                offerFavorites={cellarSegment === 'tried'}
                priceBounds={cellarPriceBounds}
                types={cellarTypes}
                wines={cellarSegment === 'wishlist' ? cellarWishlist : cellarTried}
                shown={visible.length}
              />
            )}

            {cellarSegment === 'tried' && cellarTried.length === 0 ? (
              cellarPending ? (
                <CellarSkeleton />
              ) : cellarLoadFailed && !cellarShown ? null : (
                <>
                  <CellarExample
                    example={cellarExampleVisible(cellarTried.length, exampleDismissed)}
                    onPickLoved={() => {
                      track({ name: 'loved_wines_opened', props: {} })
                      setLovedWinesOpen(true)
                    }}
                    onScan={() => startAddWine('tried', true)}
                    onImport={() => openHistoryImport('empty_cellar')}
                    onRemove={() => {
                      dismissCellarExample(exampleUserId)
                      setExampleDismissed(true)
                    }}
                  />
                  {tasteQuizPromptVisible && (
                    <TasteQuizPrompt onStart={openTasteQuiz} onDismiss={dismissTasteQuizPrompt} />
                  )}
                </>
              )
            ) : cellarSegment === 'wishlist' && cellarWishlist.length === 0 && cellarPending ? (
              <CellarSkeleton />
            ) : cellarSegment === 'wishlist' && cellarWishlist.length === 0 && cellarLoadFailed && !cellarShown ? null : cellarSegment === 'wishlist' && cellarWishlist.length === 0 ? (
              <section className="empty cellar-empty">
                <p className="cellar-empty-text">
                  Nothing to try yet. Scan a wine list or a shop shelf, then save the bottles you like.
                </p>
                <button type="button" className="btn primary" onClick={() => selectTab('scan')}>
                  Scan a wine list
                </button>
              </section>
            ) : visible.length === 0 ? (
              <section className="cellar-no-match">
                <h2>
                  {hiddenByFilters > 0
                    ? `Your filters hide ${hiddenByFilters} ${hiddenByFilters === 1 ? 'match' : 'matches'} for “${search.trim()}”`
                    : search.trim()
                      ? `No “${search.trim()}” in ${cellarSegment === 'wishlist' ? 'Want to try' : 'the wines you’ve tried'}`
                      : 'No wines match your filters'}
                </h2>
                {/* Each button takes off one thing and keeps the other. */}
                {hiddenByFilters > 0 && (
                  <button type="button" className="btn primary" onClick={() => changeFilters(NO_CELLAR_FILTERS)}>
                    {`Show ${hiddenByFilters === 1 ? 'it' : 'them'} without filters`}
                  </button>
                )}
                {foundOnOtherSide > 0 && (
                  <button
                    type="button"
                    className={`btn ${hiddenByFilters > 0 ? 'ghost' : 'primary'}`}
                    onClick={() => {
                      // Only the search goes along: the count is of what it finds there.
                      setTypeFilter('All')
                      setPriceFilter(null)
                      setFavoriteFilter(false)
                      if (cellarSegment === 'wishlist') showTried()
                      else showWantToTry()
                    }}
                  >
                    {`See ${foundOnOtherSide} in ${cellarSegment === 'wishlist' ? 'Tried' : 'Want to try'}`}
                  </button>
                )}
                {search.trim() ? (
                  <button type="button" className="btn ghost" onClick={() => setSearch('')}>
                    Clear search
                  </button>
                ) : (
                  cellarFiltered && (
                    <button type="button" className="btn ghost" onClick={() => changeFilters(NO_CELLAR_FILTERS)}>
                      Clear all filters
                    </button>
                  )
                )}
              </section>
            ) : cellarSegment === 'wishlist' ? (
              <ol className="wishlist-list">
                {visible.map((wine) => (
                  <WishlistCard
                    key={wine.id}
                    wine={wine}
                    prediction={wishlistPredictions.get(wine.id) ?? null}
                    predictionLocked={!pro}
                    onUpgrade={() => openPaywall('predicted_score')}
                    onMarkTried={() => {
                      if (atFreeLimit) {
                        openPaywall('cellar_full')
                        return
                      }
                      setFormMode('tried')
                      setEditing(wine)
                      setFormCreate(false)
                      setFormOpen(true)
                    }}
                    onEdit={() => {
                      setFormMode('wishlist')
                      setEditing(wine)
                      setFormCreate(false)
                      setFormOpen(true)
                    }}
                    onDelete={() => handleDelete(wine)}
                  />
                ))}
              </ol>
            ) : (
              <ol className="wine-list">
                {(bands.length > 0 ? bands : [{ label: '', wines: visible }]).flatMap((band) => [
                  band.label && (
                    <li key={`band ${band.label}`} className="cellar-band">
                      <h2>{band.label}</h2>
                      <span>
                        {band.wines.length} {band.wines.length === 1 ? 'wine' : 'wines'}
                      </span>
                    </li>
                  ),
                  ...band.wines.map((wine) => (
                    <WineCard
                      key={wine.id}
                      wine={wine}
                      rank={rankById.get(wine.id) ?? 0}
                      rankingPreference={rankingPreference}
                      withFriendsLabel={formatWithFriendsNames(wine, friendNameById)}
                      activeTagFilter={tagFilter}
                      onTagFilter={(id) => setTagFilter(tagFilter === id ? null : id)}
                      onEdit={(at) => {
                        // The form would open with the date being taken off, and Save would put it back.
                        if (refusedForUndo(wine.id)) return false
                        setFormMode('tried')
                        setEditing(wine)
                        setFormOpenAt(at)
                        setFormCreate(false)
                        setFormOpen(true)
                      }}
                      onToggleFavorite={() => void handleToggleFavorite(wine)}
                      onDelete={() => handleDelete(wine)}
                      onPourAgain={() => void handlePourAgain(wine)}
                      onDetailsGone={dropPourToasts}
                    />
                  )),
                ])}
              </ol>
            )}
            {cellarSegment === 'tried' &&
              !noCopy &&
              stats &&
              !cellarNarrowed && (
              <footer className="cellar-foot">
                {ratedTriedCount >= TOP_LIST_MIN && (
                  <div className="cellar-share-top">
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={sharingTopList}
                      onClick={() => void handleShareTopList()}
                    >
                      <IconShare size={16} />
                      {sharingTopList ? 'Preparing…' : `Share my top ${Math.min(ratedTriedCount, TOP_LIST_SIZE)}`}
                    </button>
                  </div>
                )}
                <button type="button" className="cellar-foot-line" onClick={goToInsightsTab}>
                  {stats.count} {stats.count === 1 ? 'wine' : 'wines'}
                  {stats.avg != null && `, ${formatAverageNumber(stats.avg)} on average`}
                  <IconChevron size={14} />
                </button>
                {!pro && !atFreeLimit && !nearFreeLimit && <FreeWinesUsed count={stats.count} onClick={() => openPaywall('cellar_counter')} />}
              </footer>
            )}
          </>
        )}
        </Suspense>
      </main>

      {!isNativeIosTabBar() && (
      <nav className="tabs tabs-dock" aria-label="Main">
        <button
          type="button"
          className={`tab tab-icon ${view === 'cellar' ? 'active' : ''}${activeGuide?.tab === 'cellar' ? ' tour-target' : ''}`}
          aria-label="Cellar"
          aria-current={view === 'cellar' ? 'page' : undefined}
          onClick={() => tapTab('cellar')}
        >
          <IconCellarList className="tab-icon-svg" size={22} />
          <span className="tab-dock-label">Cellar</span>
        </button>
        {(cloudUser || activeGuide?.tab === 'friends') && (
          <button
            type="button"
            className={`tab tab-icon ${view === 'friends' ? 'active' : ''}${activeGuide?.tab === 'friends' ? ' tour-target' : ''}`}
            aria-label="Social"
            aria-current={view === 'friends' ? 'page' : undefined}
            onClick={() => tapTab('friends')}
          >
            <IconChatBubble className="tab-icon-svg" size={22} />
            <span className="tab-dock-label">Social</span>
          </button>
        )}
        <button
          type="button"
          className={`tab tab-icon tab-fab ${view === 'scan' ? 'active' : ''}${activeGuide?.tab === 'scan' ? ' tour-target' : ''}`}
          aria-label="Add"
          aria-current={view === 'scan' ? 'page' : undefined}
          onClick={() => tapTab('scan')}
        >
          <span className="tab-fab-bubble" aria-hidden="true">
            <IconPlus className="tab-fab-icon" size={28} />
          </span>
          <span className="tab-dock-label">Add</span>
        </button>
        <button
          type="button"
          className={`tab tab-icon ${view === 'insights' ? 'active' : ''}`}
          aria-label={pro ? 'Stats' : 'Stats (Pro feature)'}
          aria-current={view === 'insights' ? 'page' : undefined}
          onClick={() => tapTab('insights')}
        >
          <span className="tab-icon-anchor">
            <IconBarChart className="tab-icon-svg" size={22} />
            {!pro && (
              <span className="tab-lock-badge" role="img" aria-label="Decanti Pro" title="Decanti Pro">
                <IconLock className="tab-lock-icon" size={9} />
              </span>
            )}
          </span>
          <span className="tab-dock-label">Stats</span>
        </button>
        <button
          type="button"
          className={`tab tab-icon ${view === 'more' ? 'active' : ''}${activeGuide?.tab === 'more' ? ' tour-target' : ''}`}
          aria-label="More"
          aria-current={view === 'more' ? 'page' : undefined}
          onClick={() => tapTab('more')}
        >
          <IconEllipsis className="tab-icon-svg tab-icon-more" size={22} />
          <span className="tab-dock-label">More</span>
        </button>
      </nav>
      )}


      {formOpen && (
        <Suspense fallback={<SheetLoading onTabTap={closeForm} />}>
        <WineForm
          initial={editing}
          formMode={formMode}
          autoOpenScan={autoOpenScan === true}
          scanPhoto={typeof autoOpenScan === 'object' ? autoOpenScan : null}
          cellarWines={wines}
          completedJourneys={completedJourneys}
          onSave={handleSave}
          onViewExisting={showExistingWine}
          onClose={closeForm}
          createNew={formCreate}
          fromScan={formCreate && formFromScan}
          openAt={formOpenAt}
          rankingPreference={rankingPreference}
          pro={pro}
          signedIn={Boolean(cloudUser)}
          cantConnect={cantConnect}
          cloudConfigured={isSupabaseConfigured}
          userId={cloudUser?.id}
          tastePrior={tastePrior}
          friendWines={friendRatedWines}
          onUpgrade={(source) => openPaywall(source)}
        />
        </Suspense>
      )}

      {/* Before the Pro sheet, which opens over it and comes back to it (#877). */}
      {historyImportOpen && (
        <ImportHistorySheet
          existing={wines}
          cellarSettled={!cellarPending}
          pro={pro}
          freeSlots={pro ? null : Math.max(0, FREE_WINE_LIMIT - triedCount(wines))}
          canHoldBack={!!cloudUser}
          covered={paywallSource !== null}
          arrival={importArrival}
          onImport={handleHistoryImport}
          onGoPro={goProFromImport}
          waitingScores={(list) => (cloudUser ? waitingScores(heldWines(cloudUser.id), list) : 0)}
          onDropPicked={dropPickedImport}
          onRetry={() => void retryImportArrival()}
          onSeeCellar={() => {
            setFriendView(null)
            setView('cellar')
            setCellarSegment('tried')
          }}
          onClose={closeHistoryImport}
        />
      )}

      {paywallSource && (
        <ProPaywallSheet
          source={paywallSource}
          winesUsed={noCopy ? undefined : triedCount(wines)}
          signedIn={Boolean(cloudUser)}
          cloudConfigured={configured}
          offlineMode={offlineMode}
          pro={pro}
          profileId={profile?.id}
          onSignIn={() => exitOffline()}
          guest={isGuest}
          onSaveAccount={() => openSaveAccount('Pro is tied to your account, so it follows you to a new phone.')}
          onProUnlocked={(opts) => {
            void handleProUnlocked(opts)
            // The sheet closes itself, so the note goes over the screen behind it.
            if (importArrivalRef.current) waitingSyncNoteRef.current = opts?.syncNote ?? null
            else if (opts?.syncNote) showToast(opts.syncNote, 'info', LONG_TOAST_MS)
          }}
          onMoreOptions={() => {
            closeHistoryImport()
            goToAccount(true)
          }}
          onClose={closePaywall}
        />
      )}

      {saveAccountReason && isGuest && (
        <AuthScreen
          save={{
            reason: saveAccountReason,
            onClose: () => {
              setEmailCodeOpen(false)
              setSaveAccountReason(null)
            },
            onBeforeSignIn: () => {
              if (!cloudUser) return
              saveGuestCarryOver(cloudUser.id, wines)
              void photoMover.askTicket(cloudUser.id, wines)
            },
          }}
        />
      )}

      {yearRecapOpen && <YearInWine recap={yearRecap} progress={yearProgress} onClose={() => setYearRecapOpen(false)} />}

      {tasteQuiz && (
        <TasteQuiz
          retake={tasteQuiz.retake}
          initialAnswers={tastePrior?.answers}
          onComplete={completeTasteQuiz}
          onSkip={() => closeTasteQuiz(true)}
          onClose={() => closeTasteQuiz(false)}
          onSeeMatches={tasteQuiz.fromResults ? () => closeTasteQuiz(false) : undefined}
          onScanMenu={
            tasteQuiz.fromResults
              ? undefined
              : () => {
                  closeTasteQuiz(false)
                  setFriendView(null)
                  setView('scan')
                }
          }
          onAddWine={
            tasteQuiz.fromResults
              ? undefined
              : () => {
                  closeTasteQuiz(false)
                  startAddWine('tried', true)
                }
          }
          onRankingPreference={
            !cantConnect && needsRankingPreferenceSetup(profile?.rankingPreference, {
              profilePending: Boolean(cloudUser) && !profileReady,
            })
              ? (preference) => applyRankingPreference(preference, 'quiz')
              : undefined
          }
        />
      )}

      {rankingSetupOpen && (
        <RankingPreferenceModal
          onChoose={handleRankingPreferenceChoose}
          onSkip={handleRankingPreferenceSkip}
          onLater={() => {
            // Not an answer, so nothing is stored: asked again on the next launch, not after the next sheet.
            setRankingSkippedBy(rankingPromptAccount(cloudUser?.id))
            setRankingSetupOpen(false)
          }}
          busy={rankingSetupBusy}
        />
      )}

      {activeGuide && (
        <UserGuide
          step={activeGuide}
          index={guideStep}
          total={USER_GUIDE_STEPS.length}
          onBack={() => setGuideStep((step) => Math.max(0, step - 1))}
          onNext={() => setGuideStep((step) => Math.min(USER_GUIDE_STEPS.length - 1, step + 1))}
          onDismiss={finishGuide}
          onTried={() => guideScan('tried')}
          onWishlist={() => guideScan('wishlist')}
        />
      )}

      <ShareWineCardSheet
        open={topShare != null}
        input={topShare}
        onClose={() => {
          topShareRef.current = null
          setTopShare(null)
        }}
      />

      {lovedWinesOpen && (
        <Suspense fallback={<SheetLoading onTabTap={() => setLovedWinesOpen(false)} />}>
          <PickLovedWines
            onSave={handleLovedWines}
            onAddOther={() => {
              setLovedWinesOpen(false)
              startAddWine('tried', false)
            }}
            onClose={() => setLovedWinesOpen(false)}
          />
        </Suspense>
      )}
      <input
        ref={importInputRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) handleImportFile(file)
          e.target.value = ''
        }}
      />
      {uploadOffer && offerSplit && !(uploadOffer.behindPro && paywallSource) && (
        <UploadLocalWinesSheet
          total={offerTotal}
          fitsFree={offerTotal - offerSplit.waits.length}
          list={offerList(offerSplit)}
          pro={pro}
          again={uploadOffer.again}
          last={uploadOffer.last && !uploadOffer.failed}
          busy={uploadBusy}
          onUpload={() => void bringOfferedWines(uploadOffer, false)}
          onUpgrade={() => void bringOfferedWines(uploadOffer, true)}
          onDismiss={(someWait) => dismissOffer(uploadOffer, someWait)}
          onLater={() => setUploadOffer(null)}
        />
      )}
      {rankReveal && (
        <RankReveal
          wine={rankReveal.wine}
          placement={rankReveal.placement}
          rankingPreference={rankingPreference}
          onClose={closeRankReveal}
          onShare={() => {
            const input = { wine: rankReveal.wine, score: rankReveal.wine.rating }
            topShareRef.current = input
            pendingReviewRef.current = null
            setRankReveal(null)
            setTopShare(input)
          }}
          onAddAnother={() => {
            closeRankReveal()
            startAddWine('tried', false)
          }}
          onRate={() => {
            const wine = wines.find((item) => item.id === rankReveal.wine.id) ?? rankReveal.wine
            closeRankReveal()
            openCellarWine(wine)
          }}
        />
      )}
      {/* Badges and points queue behind the rank reveal, and an import that waited for Pro, instead of stacking on them. */}
      <BadgeUnlockToasts items={rankReveal || topShare || importArrival ? [] : badgeToastItems} onDismiss={dismissBadgeToast} />
      <XpFeedbackToasts items={rankReveal || topShare || importArrival ? [] : xpToastItems} onDismiss={dismissXpToast} />

      {!isSupabaseConfigured && (
        <p className="auth-offline-note app-footer-note">
          Your cellar is saved on this phone only.
        </p>
      )}

      <AdBannerProbe
        visible={mainAppShell && !authGateScreen && isNativeApp()}
        blockedReason={
          !adsAllowed ? `gating off (isPro=${String(profile?.isPro ?? pro)})` : undefined
        }
      />

      {demoScanOverlay === 'menu' || demoScanOverlay === 'label' ? (
        <ScanPourOverlay
          open
          variant={demoScanOverlay}
          previewUrl={`${import.meta.env.BASE_URL}brand/logo-red.png`}
        />
      ) : null}

      {OcrCheckScreen && ocrCheck ? (
        <Suspense fallback={null}>
          <OcrCheckScreen key={ocrCheck.run} cores={ocrCheck.cores} />
        </Suspense>
      ) : null}
    </div>
  )
}
