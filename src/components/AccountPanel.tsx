import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FREE_WINE_LIMIT } from '../config'
import { FREE_AI_SCANS } from '../../supabase/functions/_shared/scanQuota'
import { useFreeScansLeft } from '../lib/freeScans'
import { paywallCopy } from '../lib/paywallCopy'
import { openStoreSubscriptionManagement } from '../lib/revenueCat'
import { storeName } from '../lib/iapConfig'
import {
  isAnalyticsConfigured,
  isAnalyticsOptedOut,
  setAnalyticsOptOut,
  track,
} from '../lib/analytics'
import { saveAnalyticsOptOutToAccount } from '../lib/analyticsOptOutSync'
import { useAiScanConsent } from '../lib/aiScanConsent'
import { AI_SCAN_CONSENT_COPY } from '../lib/aiScanConsentCopy'
import { chooseAiScan } from '../lib/aiScanConsentSync'
import { confirmDeletionWithApple, hasNativeAppleSignIn } from '../lib/appleSignIn'
import { deleteFailureMessage, deleteMyAccount, mayBeDeleted, type DeleteLogin } from '../lib/deleteAccount'
import { useProCheckout, type ProUnlock } from './useProCheckout'
import type { ProLink } from '../lib/proLink'
import { fetchMyTrial, type MyTrial } from '../lib/trialDb'
import { trialEndLabel } from '../lib/proTrial'
import { trialIsActive } from '../../supabase/functions/_shared/proTrial'
import { redeemProOnServer } from '../lib/proApi'
import { ownDisplayName } from '../lib/displayName'
import { noteNameSaved } from '../lib/namePrompt'
import { avatarFailureMessage, updateDisplayName, uploadAvatar, removeAvatar, type UserProfile } from '../lib/profileDb'
import type { RankingPreference } from '../types'
import { applyAppIcon, loadStoredAppIcon, type AppIconVariant } from '../lib/appIcon'
import { applyTheme, loadThemePreference, previewTheme, type ThemePreference } from '../lib/themes'
import { RankingPreferencePicker } from './RankingPreferencePicker'
import { RatingTips } from './RatingTips'
import { APP_NAME_PRO } from '../brand'
import { referralProNote } from '../lib/referrals'
import { Avatar } from './Avatar'
import { AppIconPicker } from './AppIconPicker'
import { ThemePicker } from './ThemePicker'
import { PushNotificationSettings } from './PushNotificationSettings'
import { SettingsCommitBar } from './SettingsCommitBar'
import { SettingsMenu } from './SettingsMenu'
import { LegalDocLink } from './LegalDocLink'
import type { AccountSettingsSection } from './accountSettings'
import { BackButton } from './BackButton'
import { leaveCount } from '../lib/navMotion'
import { askConfirm } from '../lib/feedback'
import { cantReachAccount, refuseWithoutConnection } from '../lib/accountAway'
import { LoadError } from './LoadError'
import { NeedsConnection } from './NeedsConnection'
import { getSupabase } from '../lib/supabase'
import type { NameLoad } from '../lib/nameLoad'
import { useOnline } from '../lib/useOnline'

interface Props {
  profile: UserProfile | null
  email?: string
  userId?: string
  signedIn: boolean
  offlineMode: boolean
  /** The account can't be reached now (#452). */
  away?: boolean
  cloudConfigured: boolean
  pro: boolean
  /** Null while the cellar can't be shown, so its size isn't known. */
  wineCount: number | null
  rankingPreference: RankingPreference
  onRankingPreferenceSaved: (preference: RankingPreference) => Promise<void>
  highlightSubscription?: boolean
  onProfileSaved: (profile: UserProfile) => void
  /** How the read of the name went, while it hasn't come (#643). */
  nameLoad?: NameLoad
  onRetryName?: () => void
  /** After StoreKit/RevenueCat unlock; keeps Pro in UI when Supabase sync is still catching up. */
  onProUnlocked: (opts?: ProUnlock) => void
  /** The server has missed this member's purchase (#603). */
  unlinked?: boolean
  /** Asks the store and the server again. Never buys or restores. */
  onLinkPro?: () => Promise<ProLink>
  /** `notice`: what the welcome screen says once, after a deletion. */
  /** `accountDeleted`: the server said the account is gone, so this phone leaves it whatever else fails. */
  onSignOut: (notice?: string, accountDeleted?: boolean) => void
  /** 'apple' if the account has an Apple login, alone or beside another. */
  deleteLogin?: DeleteLogin
  /** Guest account: offer saving it instead of signing out. */
  guest?: boolean
  onSaveAccount?: () => void
  onSignIn: () => void
  settingsSection: AccountSettingsSection
  onSettingsSectionChange: (section: AccountSettingsSection) => void
  onBack?: () => void
  backLabel?: string
  onReplayGuide?: () => void
  onTakeTasteQuiz?: () => void
  onExport?: () => void
  onImport?: () => void
  onImportHistory?: () => void
  /** Opens the Pro plans sheet, the one place Pro is bought. */
  onUpgrade?: () => void
  /** Told while "Type DELETE to confirm" is on screen, so that nothing opens over it. */
  onDeleteArmedChange?: (armed: boolean) => void
  /** Opened from the card that asks for a name: the field starts empty, ready to type. */
  choosingName?: boolean
}

/** Long enough to read the line that says Apple's sheet is coming. */
const APPLE_NOTICE_MS = 900
/** Matt reads it (#603). The website's Contact link is the same. */
const SUPPORT_EMAIL = 'info@decantiwine.com'
/** A deletion still running after this says so (#662). */
const DELETE_SLOW_MS = 10_000

/** Someone else has signed in on this phone since, even if no screen shows it yet (#589). */
async function anotherAccountOpen(userId?: string): Promise<boolean> {
  const { data } = await getSupabase().auth.getSession().catch(() => ({ data: { session: null } }))
  return Boolean(data.session && data.session.user.id !== userId)
}

export function AccountPanel({
  profile,
  email,
  userId,
  signedIn,
  offlineMode,
  away = false,
  cloudConfigured,
  pro,
  wineCount,
  rankingPreference,
  onRankingPreferenceSaved,
  highlightSubscription = false,
  onProfileSaved,
  nameLoad = 'waiting',
  onRetryName,
  onProUnlocked,
  unlinked = false,
  onLinkPro,
  onSignOut,
  deleteLogin = 'email',
  guest = false,
  onSaveAccount,
  onSignIn,
  settingsSection,
  onSettingsSectionChange,
  onBack,
  backLabel = 'Back',
  onReplayGuide,
  onTakeTasteQuiz,
  onExport,
  onImport,
  onImportHistory,
  onUpgrade,
  onDeleteArmedChange,
  choosingName = false,
}: Props) {
  const aiScan = useAiScanConsent(userId)
  const subscriptionRef = useRef<HTMLElement>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [nameSaved, setNameSaved] = useState(false)
  // The name they haven't chosen isn't put in the field, to be deleted by hand.
  // Once the stored name is another one, the field shows it.
  const [unchosenName] = useState(profile?.displayName ?? '')
  const startEmpty = choosingName && !nameSaved && (profile?.displayName ?? '') === unchosenName
  const [displayName, setDisplayName] = useState(startEmpty ? '' : (profile?.displayName ?? ''))
  /** What was typed and isn't saved, and in whose field: a save that lands late leaves it there. */
  const typedRef = useRef<{ id?: string; name: string } | null>(null)
  const [profileError, setProfileError] = useState('')
  const profileErrorRef = useRef<HTMLParagraphElement>(null)
  const [profileBusy, setProfileBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState<'upload' | 'remove' | null>(null)
  const [profileInfo, setProfileInfo] = useState('')

  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [billingBusy, setBillingBusy] = useState(false)
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteSlow, setDeleteSlow] = useState(false)
  /** A try in this visit ended without saying whether it worked: it may have (#662). */
  const [deleteUnsure, setDeleteUnsure] = useState(false)
  /** Apple's part of a deletion: its sheet is up or about to be, or it didn't confirm (#615). */
  const [appleStep, setAppleStep] = useState<'asking' | 'unconfirmed' | null>(null)
  /** They chose "Delete without it": a retry doesn't go back through Apple's sheet. */
  const [skipApple, setSkipApple] = useState(false)
  /** Goes up each time the delete form leaves the screen. */
  const deleteLeft = useRef(0)
  const deleteStatusRef = useRef<HTMLDivElement>(null)
  const deleteActionsRef = useRef<HTMLDivElement>(null)
  const deleteErrorRef = useRef<HTMLParagraphElement>(null)
  /** Whose deletion all of this is: nothing typed or chosen for one account counts for the next (#589). */
  const [deleteFor, setDeleteFor] = useState(userId)
  if (deleteFor !== userId) {
    setDeleteFor(userId)
    resetDeleteConfirm()
    setDeleteUnsure(false)
    setDeleteBusy(false)
    setDeleteSlow(false)
  }
  /** For a deletion still waiting: whose screen this is now. */
  const accountNow = useRef(userId)
  accountNow.current = userId
  const online = useOnline()
  /** No profile read, so no name to save. */
  const noName = !profile
  /** Then, without a connection, a tap on Save name still says why (`DESIGN.md`, Offline). */
  const nameRefuses = noName && (away || !online)
  const [shareUsage, setShareUsage] = useState(() => !isAnalyticsOptedOut())
  /** What a purchase or restore said when it couldn't be linked. */
  const notLinkedNote = useRef<string | null>(null)
  const checkout = useProCheckout({
    signedIn,
    cloudConfigured,
    offlineMode,
    pro,
    profileId: profile?.id,
    onSignIn,
    onProUnlocked: (opts) => {
      notLinkedNote.current = opts?.syncNote ?? null
      onProUnlocked(opts)
    },
    onInfo: setProfileInfo,
  })
  const { path, storeIap, canCheckout, restoreBusy } = checkout
  const freeScans = useFreeScansLeft(userId)
  const iapSetupHint = checkout.setupHint
  const visibleCodeError = codeError || checkout.error
  const [myTrial, setMyTrial] = useState<MyTrial | null>(null)
  const trialActive = trialIsActive(
    myTrial && {
      ends_at: myTrial.endsAt,
      cancelled_at: myTrial.cancelledAt,
      converted_at: myTrial.convertedAt,
    },
    Date.now(),
  )
  const manageInStoreLabel = `Manage in ${storeName()}`
  const inviteProNote = referralProNote({
    isPro: profile?.isPro,
    proUntil: profile?.proUntil,
    bonusProDays: profile?.bonusProDays,
  })
  const referralOnly = Boolean(pro && profile && !profile.isPro)

  // Someone with Pro from invites whose purchase isn't linked does have Pro, so the card keeps saying so.
  const invitedNote = unlinked ? referralProNote({ isPro: false, proUntil: profile?.proUntil }) : null

  // Linked, or no subscription after all: the note that it couldn't be linked is out of date.
  useEffect(() => {
    if (unlinked || notLinkedNote.current === null) return
    const note = notLinkedNote.current
    notLinkedNote.current = null
    setProfileInfo((said) => (said === note ? '' : said))
  }, [unlinked])

  const [linking, setLinking] = useState(false)
  const [linkFailed, setLinkFailed] = useState(false)
  const linkFailedRef = useRef<HTMLParagraphElement>(null)
  // What a tap said is gone once the page or the reason for it is.
  useEffect(() => {
    if (!unlinked || settingsSection !== 'subscription') setLinkFailed(false)
  }, [unlinked, settingsSection])
  // At large text it can arrive under the tab bar.
  useEffect(() => {
    if (linkFailed) linkFailedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [linkFailed])

  const [draftRanking, setDraftRanking] = useState(rankingPreference)
  const [rankingBusy, setRankingBusy] = useState(false)
  const [rankingError, setRankingError] = useState('')
  const [rankingSaved, setRankingSaved] = useState(false)
  const rankingSaveLock = useRef(false)

  const [savedTheme, setSavedTheme] = useState<ThemePreference>(() => loadThemePreference())
  const [draftTheme, setDraftTheme] = useState<ThemePreference>(() => loadThemePreference())
  const [savedIcon, setSavedIcon] = useState<AppIconVariant>(() => loadStoredAppIcon())
  const [draftIcon, setDraftIcon] = useState<AppIconVariant>(() => loadStoredAppIcon())
  const [appearanceBusy, setAppearanceBusy] = useState(false)
  const [appearanceError, setAppearanceError] = useState('')
  const [appearanceSaved, setAppearanceSaved] = useState(false)
  const appearanceSaveLock = useRef(false)
  const savedThemeRef = useRef(savedTheme)
  const savedIconRef = useRef(savedIcon)
  savedThemeRef.current = savedTheme
  savedIconRef.current = savedIcon
  const resolvedEmail = profile?.email || email || ''
  const resolvedName = ownDisplayName(profile?.displayName)

  useEffect(() => {
    const stored = profile?.displayName ?? ''
    const typed = typedRef.current && typedRef.current.id === profile?.id ? typedRef.current.name : null
    setDisplayName(typed ?? (startEmpty ? '' : stored))
    // The field keeps what was typed, so say what the account has.
    if (typed !== null && stored && typed.trim() !== stored) setProfileInfo(`Saved as “${stored}”.`)
  }, [profile?.id, profile?.displayName, startEmpty])

  // It shows at the top, which can be scrolled away from the buttons at large text.
  useEffect(() => {
    if (!profileError) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    profileErrorRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }, [profileError])

  useEffect(() => {
    if (!signedIn || !pro || !profile?.id) {
      setMyTrial(null)
      return
    }
    let cancelled = false
    void fetchMyTrial(profile.id).then((trial) => {
      if (!cancelled) setMyTrial(trial)
    })
    return () => {
      cancelled = true
    }
  }, [signedIn, pro, profile?.id])

  const deleteOnScreen = deleteArmed && settingsSection === 'profile'
  useEffect(() => {
    onDeleteArmedChange?.(deleteOnScreen)
    return () => onDeleteArmedChange?.(false)
  }, [deleteOnScreen, onDeleteArmedChange])

  // Apple's sheet must not open over another screen, nor delete from one (#615).
  useEffect(() => {
    if (!deleteOnScreen) return
    return () => {
      deleteLeft.current += 1
    }
  }, [deleteOnScreen])

  useEffect(() => {
    if (highlightSubscription) onSettingsSectionChange('subscription')
  }, [highlightSubscription, onSettingsSectionChange])

  useEffect(() => {
    setDraftRanking(rankingPreference)
  }, [rankingPreference])

  useEffect(() => {
    if (settingsSection === 'ranking') return
    setDraftRanking(rankingPreference)
    setRankingError('')
    setRankingSaved(false)
  }, [settingsSection, rankingPreference])

  useEffect(() => {
    if (settingsSection === 'appearance') return
    setDraftTheme(savedThemeRef.current)
    setDraftIcon(savedIconRef.current)
    previewTheme(savedThemeRef.current)
    setAppearanceError('')
    setAppearanceSaved(false)
  }, [settingsSection])

  useEffect(() => {
    return () => {
      previewTheme(loadThemePreference())
    }
  }, [])

  // Applies on tap, like an iOS settings list; a failed save puts the old choice back.
  async function chooseRanking(preference: RankingPreference) {
    if (preference === draftRanking || rankingSaveLock.current) return
    if (signedIn && refuseWithoutConnection()) return
    const previous = draftRanking
    rankingSaveLock.current = true
    setDraftRanking(preference)
    setRankingError('')
    setRankingSaved(false)
    setRankingBusy(true)
    try {
      await onRankingPreferenceSaved(preference)
      setRankingSaved(true)
    } catch (err) {
      console.error('Ranking preference save failed', err)
      setDraftRanking(previous)
      setRankingError("Couldn't save that. Check your connection and try again.")
    } finally {
      rankingSaveLock.current = false
      setRankingBusy(false)
    }
  }

  function chooseTheme(next: ThemePreference) {
    setDraftTheme(next)
    setAppearanceError('')
    setAppearanceSaved(false)
    previewTheme(next)
  }

  function applyMenuTheme(next: ThemePreference) {
    setDraftTheme(next)
    setSavedTheme(next)
    setAppearanceError('')
    setAppearanceSaved(false)
    applyTheme(next)
  }

  function chooseIcon(next: AppIconVariant) {
    setDraftIcon(next)
    setAppearanceError('')
    setAppearanceSaved(false)
  }

  function cancelAppearance() {
    setDraftTheme(savedTheme)
    setDraftIcon(savedIcon)
    previewTheme(savedTheme)
    setAppearanceError('')
    setAppearanceSaved(false)
  }

  async function saveAppearance() {
    const themeChanged = draftTheme !== savedTheme
    const iconChanged = draftIcon !== savedIcon
    if ((!themeChanged && !iconChanged) || appearanceSaveLock.current) return
    appearanceSaveLock.current = true
    setAppearanceError('')
    setAppearanceSaved(false)
    setAppearanceBusy(true)
    try {
      if (themeChanged) applyTheme(draftTheme)
      if (iconChanged) await applyAppIcon(draftIcon)
      setSavedTheme(draftTheme)
      setSavedIcon(draftIcon)
      setAppearanceSaved(true)
    } catch (err) {
      setAppearanceError(String((err as Error).message ?? err))
      previewTheme(savedTheme)
    } finally {
      appearanceSaveLock.current = false
      setAppearanceBusy(false)
    }
  }

  const appearanceDirty = draftTheme !== savedTheme || draftIcon !== savedIcon

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault()
    if (!signedIn || refuseWithoutConnection() || !profile) return
    setProfileError('')
    setProfileInfo('')
    setProfileBusy(true)
    try {
      const next = await updateDisplayName(displayName)
      noteNameSaved(next, email)
      // Anything typed since the tap is still unsaved.
      if (typedRef.current?.name === displayName) typedRef.current = null
      onProfileSaved(next)
      setNameSaved(true)
      setProfileInfo('Display name saved.')
    } catch (err) {
      setProfileError(String((err as Error).message ?? err))
    } finally {
      setProfileBusy(false)
    }
  }

  async function handleRedeem(e: FormEvent) {
    e.preventDefault()
    setCodeError('')
    if (!signedIn || !cloudConfigured) {
      setCodeError('Sign in to redeem a promo code.')
      return
    }
    if (refuseWithoutConnection()) return
    try {
      await redeemProOnServer(code)
      track({ name: 'promo_redeemed' })
      onProUnlocked()
      setCode('')
      setShowCode(false)
      setProfileInfo('Pro unlocked on your account.')
    } catch (err) {
      setCodeError(String((err as Error).message ?? err))
    }
  }

  async function handleRestorePurchases() {
    setCodeError('')
    await checkout.restore()
  }

  async function handleLinkPro() {
    if (!onLinkPro || linking || refuseWithoutConnection()) return
    setLinkFailed(false)
    setLinking(true)
    const result = await onLinkPro()
    setLinking(false)
    setLinkFailed(result === 'failed')
  }

  async function handleManageBilling(report: (message: string) => void = setCodeError) {
    report('')
    setBillingBusy(true)
    try {
      await openStoreSubscriptionManagement()
    } catch (err) {
      report(String((err as Error).message ?? err))
    } finally {
      setBillingBusy(false)
    }
  }

  function resetDeleteConfirm() {
    setDeleteArmed(false)
    setDeleteConfirm('')
    setDeleteError('')
    setAppleStep(null)
    setSkipApple(false)
  }

  // Its message pushes the choices down, which can put them under the tab bar.
  // At large text that would cut off the message: then it goes to the top instead.
  useEffect(() => {
    const status = deleteStatusRef.current
    if (appleStep !== 'unconfirmed' || !status) return
    deleteActionsRef.current?.scrollIntoView({ block: 'nearest' })
    const top = status.closest('.content')?.getBoundingClientRect().top ?? 0
    if (status.getBoundingClientRect().top < top) status.scrollIntoView({ block: 'start' })
  }, [appleStep])

  // Both can arrive below the fold, or under the tab bar (#662).
  useEffect(() => {
    if (deleteSlow) deleteStatusRef.current?.scrollIntoView({ block: 'nearest' })
  }, [deleteSlow])
  useEffect(() => {
    if (deleteError) deleteErrorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [deleteError])

  /** `withoutApple`: Apple didn't confirm, and the person wants the account gone anyway. */
  async function handleDeleteAccount(withoutApple = false) {
    if (deleteConfirm !== 'DELETE' || deleteBusy || refuseWithoutConnection()) return
    setDeleteError('')
    setDeleteBusy(true)
    if (withoutApple) setSkipApple(true)
    // After a sign-in to another account, this attempt changes nothing on the screen.
    const sameAccount = () => accountNow.current === userId
    let deleted: { notice?: string } | undefined
    try {
      let code: string | undefined
      if (deleteLogin === 'apple' && !withoutApple && !skipApple && hasNativeAppleSignIn()) {
        const leftBefore = deleteLeft.current
        const leavesBefore = leaveCount()
        const left = () => deleteLeft.current !== leftBefore || !sameAccount()
        setAppleStep('asking')
        await new Promise((resolve) => setTimeout(resolve, APPLE_NOTICE_MS))
        // Back or a swipe moves the page before the form hears it has gone.
        const leaving = leaveCount() !== leavesBefore
        if (!leaving && !left()) code = (await confirmDeletionWithApple()) ?? undefined
        const someoneElse = code !== undefined && (await anotherAccountOpen(userId))
        // Gone, or going, from the form or the account: no sheet, or nothing deleted on its answer.
        if (leaving || someoneElse || left()) {
          if (sameAccount()) {
            setAppleStep(null)
            setDeleteBusy(false)
          }
          return
        }
        if (!code) {
          setAppleStep('unconfirmed')
          setDeleteBusy(false)
          return
        }
      }
      setAppleStep(null)
      const slow = setTimeout(() => sameAccount() && setDeleteSlow(true), DELETE_SLOW_MS)
      const notice = await deleteMyAccount({ login: deleteLogin, code }).finally(() => {
        clearTimeout(slow)
        if (sameAccount()) setDeleteSlow(false)
      })
      deleted = { notice }
    } catch (err) {
      const message = deleteFailureMessage(err)
      if (!sameAccount()) return
      if (mayBeDeleted(message)) setDeleteUnsure(true)
      setDeleteError(message)
      setDeleteBusy(false)
    }
    // Outside the try: the account is gone, so nothing from here on may say it failed (#662).
    // Whoever has signed in since stays signed in.
    if (deleted && !(await anotherAccountOpen(userId))) await onSignOut(deleted.notice, true)
  }

  async function handleAvatarFile(file: File) {
    if (refuseWithoutConnection()) return
    setProfileError('')
    setProfileInfo('')
    setAvatarBusy('upload')
    try {
      const next = await uploadAvatar(file)
      onProfileSaved(next)
      setProfileInfo('Profile photo updated.')
    } catch (err) {
      console.warn('Profile photo upload failed', err)
      setProfileError(avatarFailureMessage("Couldn't update your profile photo.", err))
    } finally {
      setAvatarBusy(null)
    }
  }

  async function handleRemoveAvatar() {
    if (!profile?.avatarUrl || refuseWithoutConnection()) return
    const ok = await askConfirm({ title: 'Remove your profile photo?', confirmLabel: 'Remove photo', destructive: true })
    if (!ok) return
    setProfileError('')
    setProfileInfo('')
    setAvatarBusy('remove')
    try {
      const next = await removeAvatar()
      onProfileSaved(next)
      setProfileInfo('Profile photo removed.')
    } catch (err) {
      console.warn('Profile photo remove failed', err)
      setProfileError(avatarFailureMessage("Couldn't remove your profile photo.", err))
    } finally {
      setAvatarBusy(null)
    }
  }

  return (
    <div className="account-panel">
      {onBack && (
        <div className="account-settings-toolbar">
          <BackButton label={backLabel} onClick={onBack} />
        </div>
      )}

      {signedIn && (profileInfo || profileError) && (
        <div className="account-flash">
          {profileInfo && <p className="auth-info">{profileInfo}</p>}
          {profileError && <p ref={profileErrorRef} className="form-error">{profileError}</p>}
        </div>
      )}

      {settingsSection === 'menu' && (
        <SettingsMenu
          signedIn={signedIn}
          pro={pro}
          proNotLinked={unlinked && !invitedNote}
          cloudConfigured={cloudConfigured}
          theme={savedTheme}
          onSelect={(section) => onSettingsSectionChange(section)}
          onSeePlans={signedIn && path !== 'unavailable' ? onUpgrade : undefined}
          onThemeChange={applyMenuTheme}
          onSignOut={signedIn ? () => onSignOut() : undefined}
          onSignIn={guest ? onSaveAccount : !signedIn && cloudConfigured ? onSignIn : undefined}
          guest={guest}
          onReplayGuide={onReplayGuide}
          onTakeTasteQuiz={onTakeTasteQuiz}
          onExport={onExport}
          onImport={onImport}
          onImportHistory={onImportHistory}
        />
      )}

      {settingsSection === 'profile' && signedIn && (
        <>
          <section className="account-hero">
            <Avatar
              displayName={noName ? '' : resolvedName}
              email={resolvedEmail}
              avatarUrl={profile?.avatarUrl}
              seed={profile?.id}
              size="md"
            />
            <div className="account-hero-text">
              {!noName && <h2 className="account-hero-name">{resolvedName}</h2>}
              <p className="account-hero-email">{resolvedEmail}</p>
              <div className="account-hero-actions">
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={avatarBusy !== null}
                  onClick={() => {
                    if (!refuseWithoutConnection()) avatarInputRef.current?.click()
                  }}
                >
                  {avatarBusy === 'upload' ? 'Uploading…' : profile?.avatarUrl ? 'Change photo' : 'Add photo'}
                </button>
                {profile?.avatarUrl && (
                  <button
                    type="button"
                    className="link-btn"
                    disabled={avatarBusy !== null}
                    onClick={handleRemoveAvatar}
                  >
                    {avatarBusy === 'remove' ? 'Removing…' : 'Remove'}
                  </button>
                )}
              </div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleAvatarFile(file)
                  e.target.value = ''
                }}
              />
            </div>
          </section>

          <section className="account-section">
            <form
              className="account-profile-form"
              // A shared file waits for it (useSharedFile.ts).
              data-unsaved={typedRef.current && displayName !== (profile?.displayName ?? '') ? '' : undefined}
              onSubmit={handleSaveProfile}
            >
              <label className="field">
                <span>Display name</span>
                <input
                  value={displayName}
                  onChange={(e) => {
                    typedRef.current = { id: profile?.id, name: e.target.value }
                    setDisplayName(e.target.value)
                  }}
                  placeholder={noName ? undefined : 'How friends see you'}
                  minLength={2}
                  maxLength={40}
                  required
                  enterKeyHint="done"
                  autoComplete="nickname"
                  autoFocus={choosingName}
                  // Until the name is read there is none to edit, and the read would replace what was typed (#564).
                  readOnly={noName}
                />
              </label>
              {/* Without a connection, a tap on Save name says why instead. */}
              {noName && !nameRefuses && nameLoad !== 'waiting' && (
                <LoadError
                  message="Couldn't load your name."
                  onRetry={onRetryName}
                  retryLabel={nameLoad === 'retrying' ? 'Trying…' : undefined}
                  busy={nameLoad === 'retrying'}
                />
              )}
              <button
                type="submit"
                className="btn primary small"
                disabled={profileBusy || (noName && !nameRefuses)}
                aria-disabled={noName || undefined}
              >
                {profileBusy ? 'Saving…' : 'Save name'}
              </button>
            </form>
            <label className="field account-readonly">
              <span>Email</span>
              <input value={resolvedEmail} readOnly />
            </label>
          </section>

          <section className="account-section" id="privacy">
            <h3>Privacy</h3>
            <ul className="push-settings-list">
              {userId && (
                <li>
                  <label className="push-settings-row">
                    <input
                      type="checkbox"
                      role="switch"
                      className="settings-switch"
                      aria-describedby="ai-scan-setting-detail"
                      checked={aiScan === 'allowed'}
                      // The disclosure is right here, so switching on is a yes (#616).
                      onChange={(e) => chooseAiScan(userId, e.target.checked, { from: 'settings' })}
                    />
                    <span>{AI_SCAN_CONSENT_COPY.settingLabel}</span>
                  </label>
                  <p id="ai-scan-setting-detail" className="push-settings-detail">
                    {AI_SCAN_CONSENT_COPY.settingDetail}
                  </p>
                </li>
              )}
              {isAnalyticsConfigured() && (
                <li>
                  <label className="push-settings-row">
                    <input
                      type="checkbox"
                      role="switch"
                      className="settings-switch"
                      checked={shareUsage}
                      onChange={(e) => {
                        setShareUsage(e.target.checked)
                        setAnalyticsOptOut(!e.target.checked)
                        // An opt-out also reaches the account when it is back (`syncAnalyticsOptOut`).
                        if (!cantReachAccount()) void saveAnalyticsOptOutToAccount(!e.target.checked)
                      }}
                    />
                    <span>Share usage stats to help improve Decanti</span>
                  </label>
                </li>
              )}
            </ul>
          </section>

          <section className="account-section account-delete" id="delete-account">
            <h3>Delete account</h3>
            <p id="delete-account-help">
              This permanently removes your cellar, photos, and sign-in from Decanti. An App Store
              or Google Play subscription keeps billing until you cancel it with that store.
            </p>
            {storeIap ? (
              <button
                type="button"
                className="btn ghost account-manage-billing"
                disabled={billingBusy || deleteBusy}
                onClick={() => void handleManageBilling(setDeleteError)}
              >
                {billingBusy ? 'Opening…' : manageInStoreLabel}
              </button>
            ) : null}
            {deleteArmed ? (
              <form className="account-delete-form" onSubmit={(e) => { e.preventDefault(); void handleDeleteAccount() }}>
                <label className="field">
                  <span>Type DELETE to confirm</span>
                  <input
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    aria-describedby="delete-account-help"
                    disabled={deleteBusy}
                  />
                </label>
                {/* Always on the page, so a screen reader announces what appears in it. */}
                <div className="account-delete-status" role="status" ref={deleteStatusRef}>
                  {appleStep === 'asking' && <p>Apple will ask you to confirm.</p>}
                  {deleteSlow && <p>Still deleting your account. Keep Decanti open.</p>}
                  {appleStep === 'unconfirmed' && (
                    // After a try nobody answered, "nothing was deleted" may be false (#718).
                    <p>
                      Not confirmed with Apple, {deleteUnsure ? 'and your account may already be deleted' : 'so nothing was deleted'}. Try
                      again, or delete without Apple’s confirmation and remove Decanti from your Apple Account yourself.
                    </p>
                  )}
                </div>
                <div className="account-delete-actions" ref={deleteActionsRef}>
                  <button
                    type="submit"
                    className="btn danger"
                    disabled={deleteConfirm !== 'DELETE' || deleteBusy}
                  >
                    {deleteBusy ? 'Deleting…' : appleStep === 'unconfirmed' ? 'Try again' : 'Delete account'}
                  </button>
                  {appleStep === 'unconfirmed' && (
                    <button
                      type="button"
                      className="btn ghost"
                      disabled={deleteConfirm !== 'DELETE'}
                      onClick={() => void handleDeleteAccount(true)}
                    >
                      Delete without it
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={deleteBusy}
                    onClick={resetDeleteConfirm}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  setDeleteError('')
                  if (!refuseWithoutConnection()) setDeleteArmed(true)
                }}
              >
                Delete account
              </button>
            )}
            {deleteError && <p ref={deleteErrorRef} className="form-error" role="alert">{deleteError}</p>}
          </section>
        </>
      )}

      {settingsSection === 'subscription' && (
        <section
          ref={subscriptionRef}
          className={`account-section sub-page ${highlightSubscription ? 'account-section-highlight' : ''}`}
          id="subscription"
        >
          <div className={`sub-status ${pro ? 'pro' : 'free'}`}>
            <div className="sub-status-head">
              <span className="sub-status-name">{pro ? APP_NAME_PRO : 'Free plan'}</span>
              {pro && <span className="pro-badge">PRO</span>}
            </div>
            {pro ? (
              <p className="sub-status-detail">
                {unlinked
                  ? invitedNote ?? `Your account doesn't have Pro yet. AI scans and adding more than ${FREE_WINE_LIMIT} wines wait for it.`
                  : referralOnly && inviteProNote
                  ? inviteProNote
                  : trialActive && myTrial
                    ? myTrial.cancelledAt
                      ? `Free trial ends ${trialEndLabel(myTrial.endsAt)} and won’t renew.`
                      : `Free trial · yearly starts ${trialEndLabel(myTrial.endsAt)}. Cancel before then to pay nothing.`
                    : storeIap && !referralOnly
                      ? `Billed through ${storeName()}. Thanks for supporting Decanti.`
                      : 'Every Pro feature is on.'}
              </p>
            ) : (
              <div className="sub-usage">
                {wineCount !== null && (
                  <>
                    <div className="sub-usage-row">
                      <span>Wines</span>
                      <span>
                        {Math.min(wineCount, FREE_WINE_LIMIT)} of {FREE_WINE_LIMIT}
                      </span>
                    </div>
                    <div
                      className={`sub-meter${wineCount >= FREE_WINE_LIMIT ? ' full' : wineCount >= FREE_WINE_LIMIT - 2 ? ' near' : ''}`}
                      role="progressbar"
                      aria-label="Wines used on the free plan"
                      aria-valuemin={0}
                      aria-valuemax={FREE_WINE_LIMIT}
                      aria-valuenow={Math.min(wineCount, FREE_WINE_LIMIT)}
                    >
                      <span style={{ width: `${Math.min(100, (wineCount / FREE_WINE_LIMIT) * 100)}%` }} />
                    </div>
                  </>
                )}
                {signedIn && freeScans !== null && (
                  <div className="sub-usage-row">
                    <span>Free AI scans</span>
                    <span>
                      {freeScans} of {FREE_AI_SCANS} left
                    </span>
                  </div>
                )}
              </div>
            )}
            {pro && !referralOnly && inviteProNote && <p className="sub-status-note">{inviteProNote}</p>}
          </div>

          {(!pro || referralOnly) && (
            <div className="sub-offer">
              <h3 className="sub-heading">With {APP_NAME_PRO}</h3>
              <ul className="pro-paywall-benefits sub-features">
                {paywallCopy('settings').benefits.map((benefit) => (
                  <li key={benefit}>{benefit}</li>
                ))}
              </ul>

              {canCheckout && storeIap && iapSetupHint && <p className="form-error">{iapSetupHint}</p>}

              {path === 'unavailable' ? (
                <p className="sub-muted">Purchases are unavailable in this build.</p>
              ) : !signedIn ? (
                <button type="button" className="btn primary sub-cta" onClick={onSignIn}>
                  Sign in to subscribe
                </button>
              ) : onUpgrade ? (
                <button type="button" className="btn primary sub-cta" onClick={onUpgrade}>
                  See plans
                </button>
              ) : null}
            </div>
          )}

          {unlinked && (
            <div className="sub-link-pro">
              <button type="button" className="btn primary sub-cta" disabled={linking} onClick={() => void handleLinkPro()}>
                {linking ? 'Linking…' : 'Try linking again'}
              </button>
              {/* In the page from the start, so that what is put in it is read out. */}
              <p ref={linkFailedRef} className="auth-info" role="status">
                {linkFailed ? 'Still not linked. Try again later, or email support.' : ''}
              </p>
              <a className="link-btn" href={`mailto:${SUPPORT_EMAIL}`}>
                Email support
              </a>
            </div>
          )}

          {pro && !referralOnly && canCheckout && storeIap && (
            <button
              type="button"
              className="btn ghost sub-cta"
              disabled={billingBusy}
              onClick={() => void handleManageBilling()}
            >
              {billingBusy ? 'Opening…' : manageInStoreLabel}
            </button>
          )}

          {showCode && canCheckout && (!pro || referralOnly) && (
            <form className="account-code-row sub-code-row" data-unsaved={code.trim() ? '' : undefined} onSubmit={handleRedeem}>
              <input
                value={code}
                onChange={(e) => {
                  setCode(e.target.value)
                  setCodeError('')
                }}
                placeholder="Promo code"
                aria-label="Promo code"
                autoFocus
              />
              <button type="submit" className="btn ghost">
                Redeem
              </button>
            </form>
          )}
          {visibleCodeError && <p className="form-error">{visibleCodeError}</p>}

          <div className="sub-links">
            {path === 'store' && canCheckout && (!pro || referralOnly) && (
              <button
                type="button"
                className="link-btn"
                disabled={restoreBusy}
                onClick={handleRestorePurchases}
              >
                {restoreBusy ? 'Restoring…' : 'Restore purchases'}
              </button>
            )}
            {canCheckout && (!pro || referralOnly) && !showCode && (
              <button type="button" className="link-btn" onClick={() => setShowCode(true)}>
                Promo code
              </button>
            )}
            <LegalDocLink file="privacy.html">Privacy</LegalDocLink>
            <LegalDocLink file="terms.html">Terms</LegalDocLink>
          </div>

          {!signedIn && cloudConfigured && offlineMode && (
            <p className="sub-muted">Signing in also syncs your cellar across devices.</p>
          )}
        </section>
      )}

      {settingsSection === 'appearance' && (
        <>
          <SettingsCommitBar
            className="settings-commit-leading"
            hint="The theme previews right away. Save changes keeps the theme and icon."
            dirty={appearanceDirty}
            busy={appearanceBusy}
            saved={appearanceSaved}
            error={appearanceError}
            onSave={() => void saveAppearance()}
            onCancel={cancelAppearance}
          />
          <section className="account-section">
            <h3>Theme</h3>
            <ThemePicker theme={draftTheme} disabled={appearanceBusy} onChange={chooseTheme} />
          </section>
          <section className="account-section">
            <h3>App icon</h3>
            <AppIconPicker icon={draftIcon} disabled={appearanceBusy} onChange={chooseIcon} />
          </section>
        </>
      )}

      {settingsSection === 'notifications' && !profile && away && (
        <NeedsConnection title="Notifications" message="Connect to the internet to see and change these." />
      )}

      {settingsSection === 'notifications' && profile && (
        <PushNotificationSettings
          userId={profile.id}
          signedIn={signedIn}
          cloudConfigured={cloudConfigured}
        />
      )}

      {settingsSection === 'rating-tips' && (
        <RatingTips
          rankingPreference={rankingPreference}
          onOpenRankingPreference={() => onSettingsSectionChange('ranking')}
        />
      )}

      {settingsSection === 'ranking' && (
        <RankingPreferencePicker
          value={draftRanking}
          onChange={(preference) => void chooseRanking(preference)}
          disabled={rankingBusy}
        >
          <p className="ranking-preference-status" role="status">
            {rankingError ? (
              <span className="form-error">{rankingError}</span>
            ) : rankingSaved ? (
              'Saved. Your wines are scored this way now.'
            ) : (
              'Changes how every wine in your cellar is scored.'
            )}
          </p>
        </RankingPreferencePicker>
      )}

      {!signedIn && settingsSection === 'appearance' && cloudConfigured && offlineMode && (
        <section className="account-section account-cloud-cta">
          <h3>Cloud sync</h3>
          <p>Sign in to sync your cellar across devices and share ratings with friends.</p>
          <button type="button" className="btn primary" onClick={onSignIn}>
            Sign in or create account
          </button>
        </section>
      )}

      {!cloudConfigured && settingsSection === 'subscription' && (
        <section className="account-section account-cloud-cta">
          <h3>Accounts</h3>
          <p>Accounts and friends aren&apos;t available in this version of Decanti. Your cellar is saved on this phone.</p>
        </section>
      )}
    </div>
  )
}
