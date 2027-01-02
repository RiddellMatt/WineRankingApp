import { Fragment, useState, useEffect, useLayoutEffect, useRef, type FormEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { useAuth } from '../context/AuthContext'
import { APP_NAME, APP_TAGLINE } from '../brand'
import { authFieldErrors, emailFormVisible, usePhoneAuthLayout, type AuthField } from '../lib/authEntry'
import { DecantiLogo, usesThemeWordmarkLogo } from './DecantiLogo'
import { LegalDocLink } from './LegalDocLink'
import { useAppTheme } from '../lib/useAppTheme'
import { OAUTH_CANCEL_EVENT, OAUTH_ERROR_EVENT, OAUTH_SUCCESS_EVENT } from '../lib/mobileOAuth'
import { APPLE_SIGN_IN_CANCELLED, hasNativeAppleSignIn } from '../lib/appleSignIn'
import { dismissKeyboard, focusNextTextField, isTextField } from '../lib/keyboardInset'
import { isNativeApp } from '../lib/platform'
import { CODE_SAVED_NOTHING, CODE_WAIT_SECONDS, secondsToWait, type EmailCodeFlow } from '../lib/emailCode'
import { SHARED_FILE_WORDS } from '../lib/sharedFile'
import { useSharedFile } from '../lib/useSharedFile'
import { COULD_NOT_REACH, EMAIL_NOT_CONFIRMED, IDENTITY_ALREADY_USED, RESET_CODE_FAILED } from '../lib/supabaseConfig'
import { fitNotice } from '../lib/noticeRoom'
import { holdOfflineRoom } from '../lib/offlineRoom'
import { watchConnection, wayInNoticeText, type WayInNotice, type WayInResult } from '../lib/authWayIn'
import { BackButton } from './BackButton'
import { CloseButton } from './CloseButton'
import { ProviderButton, type SignInProvider } from './ProviderButton'
import { ResetCodeField, type ResetCodeStatus } from './ResetCodeField'
import { RESET_CODE_LENGTH } from '../lib/passwordReset'
import { MIN_PASSWORD_LENGTH } from '../lib/passwordRule'
import { askDiscard, useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import {
  clearRememberedReferralCode,
  loadRememberedReferralCode,
  normalizeReferralCode,
  REFERRAL_CAPTURED_EVENT,
  rememberReferralCode,
} from '../lib/referrals'

/** Survives the trip to the system browser and back. */
let lastProvider: SignInProvider = 'apple'

/** The buttons that sign in without a form; the tapped one reads "Connecting…". */
type WayInButton = SignInProvider | 'guest'

interface Notice {
  /** 'left': the person gave up the account that was saved. 'ended': why they are here without asking (`endedNotice`). */
  kind: WayInNotice | 'left' | 'ended'
  guest?: boolean
  /** With "Use another account" under it (#452). */
  canLeave?: boolean
  /** Hidden, but its room stays, so no button moves under a finger that is about to tap. */
  cleared?: true
  /** Save sheet with a "Sign in with …" button: it stands in for that button's explanation. */
  atButton?: boolean
}

type AuthMode = 'signin' | 'signup' | 'forgot' | 'code' | 'confirm'

export interface SaveAccountOptions {
  /** Why we're asking now, in one sentence. */
  reason: string
  onClose: () => void
  /** Called before signing in to a different, existing account, so the guest's wines can come along. */
  onBeforeSignIn: () => void
}

/** The provider buttons, with every place the save sheet's message can go: above, between and below them. */
const PROVIDERS_AND_PLACES = [0, 'apple', 1, 'google', 2] as const
const TAKEN_MESSAGE_ID = 'auth-taken-message'

/** Call before changing what sits above the save sheet's tapped button (the welcome screen has `noticeRoom`). */
function holdProvider(screen: HTMLElement | null, held: { current: { button: Element; top: number } | null }) {
  const button = screen?.querySelector(`.auth-card .btn.oauth.${lastProvider}`)
  if (button && screen?.classList.contains('auth-save')) held.current = { button, top: button.getBoundingClientRect().top }
}

/**
 * The welcome screen, or with `save`, the sheet a guest uses to save their
 * account: the same buttons, but they link a login to the guest's user id.
 */
export function AuthScreen({ save }: { save?: SaveAccountOptions } = {}) {
  const theme = useAppTheme()
  const showThemeLogo = usesThemeWordmarkLogo(theme)
  const {
    signIn,
    signUp,
    signInWithOAuth,
    sendPasswordReset,
    verifyResetCode,
    emailCode,
    emailCodeSentAt,
    sendEmailCode,
    verifyEmailCode,
    setEmailCodeOpen,
    resetLinkError,
    clearResetLinkError,
    user,
    configError,
    continueAsGuest,
    saveGuestWithOAuth,
    saveGuestWithEmail,
    recheckConnection,
    canLeave,
    leaveSavedAccount,
    endedNotice,
  } = useAuth()
  const isSheet = Boolean(save)
  const sharedFile = useSharedFile()
  const phone = usePhoneAuthLayout()
  const [referralCode, setReferralCode] = useState(loadRememberedReferralCode)
  // A code this person still has to enter, from before the app or the sheet was closed (#931).
  const [unfinished] = useState(emailCode)
  const [emailOpen, setEmailOpen] = useState(() => Boolean(unfinished || loadRememberedReferralCode()))
  // 'code': the reset email is sent, and its code is typed here. 'confirm': the same for a new address.
  const [mode, setMode] = useState<AuthMode>(
    unfinished ? 'confirm' : save || loadRememberedReferralCode() ? 'signup' : 'signin',
  )
  // Providers whose login already has an account: their button signs in to it (save sheet only).
  const [takenProviders, setTakenProviders] = useState<readonly SignInProvider[]>([])
  // Their explanation goes under the button when there is no room for it above.
  const [messageBelow, setMessageBelow] = useState(false)
  const showEmail = emailFormVisible({
    phone,
    emailOpened: emailOpen,
    hasReferral: Boolean(normalizeReferralCode(referralCode)),
  })
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState(unfinished?.email ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AuthField, string>>>({})
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  // Which button `busy` belongs to; null when it is the email form.
  const [tapped, setTapped] = useState<WayInButton | null>(null)
  const [leaving, setLeaving] = useState(false)
  // No connection, or a saved account that isn't back yet. A status, not an error.
  // Set through `showNotice`, except where the whole form changes.
  const [notice, setNotice] = useState<Notice | null>(() => (endedNotice && !save ? { kind: 'ended' } : null))
  const noticeRef = useRef<HTMLDivElement>(null)
  const leaveRef = useRef<HTMLButtonElement>(null)
  /** Whether a provider button in the save sheet reads "Sign in with …". */
  const hasTaken = useRef(false)
  /** The save sheet's tapped provider button, and where it was before the sheet's content changed. */
  const held = useRef<{ button: Element; top: number } | null>(null)
  /** The email form's error or confirmation, or the save sheet's error while that form isn't open. */
  const saidRef = useRef<HTMLParagraphElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  /** The button a message must not move: the form's own, or the last of the choices. */
  const stillRef = useRef<HTMLButtonElement>(null)
  /** Where that button was before the message changed. */
  const stillAt = useRef<number | null>(null)
  const [resendWait, setResendWait] = useState(() => (unfinished ? secondsToWait(unfinished.sentAt) : 0))
  /** When another code may be sent: a phone stops the countdown while the person is in Mail. */
  const resendAt = useRef(Date.now() + resendWait * 1000)
  /** What the 'confirm' code is for, the form it came from, and whether one was sent to this address. */
  const [confirming, setConfirming] = useState<{ flow: EmailCodeFlow; from: 'signin' | 'signup'; sent: boolean }>({
    flow: unfinished?.flow ?? 'signup',
    from: 'signup',
    sent: true,
  })
  const [resending, setResending] = useState(false)
  /** A guest's save was refused because an email went less than a minute ago. `resendWait` counts it down. */
  const [tooSoon, setTooSoon] = useState(false)
  /** What the code screen says under the boxes, with "Try again". */
  const codeSaidRef = useRef<HTMLDivElement>(null)
  const [code, setCode] = useState('')
  const [codeStatus, setCodeStatus] = useState<ResetCodeStatus>('idle')
  const [codeAttempt, setCodeAttempt] = useState(0)
  const confirmingEmail = mode === 'confirm'
  const enteringCode = mode === 'code' || confirmingEmail
  const alone = mode === 'forgot' || enteringCode
  // No code can save this account now: only another address can (#1081).
  const savedNothing = confirmingEmail && error === CODE_SAVED_NOTHING
  const startOverRef = useRef<HTMLButtonElement>(null)
  // The boxes that had the focus are gone.
  useLayoutEffect(() => {
    if (savedNothing) startOverRef.current?.focus({ preventScroll: true })
  }, [savedNothing])

  // Supabase sends one code a minute.
  const counting = resendWait > 0
  useEffect(() => {
    if (!counting) return
    const id = window.setInterval(() => setResendWait(Math.max(0, Math.ceil((resendAt.current - Date.now()) / 1000))), 1000)
    return () => window.clearInterval(id)
  }, [counting])

  function waitToResend(seconds: number) {
    resendAt.current = Date.now() + seconds * 1000
    setResendWait(seconds)
  }

  // Open again, so it comes back after a restart too.
  useEffect(() => {
    if (unfinished) setEmailCodeOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (user && !save) setBusy(false)
  }, [user, save])

  /** Changes the message without moving the button under it. */
  function showNotice(next: Notice | null) {
    stillAt.current = stillRef.current?.getBoundingClientRect().top ?? null
    setNotice(next)
  }

  /** A new tap: the message goes, and its room stays until the answer. */
  function hushNotice() {
    setNotice((shown) => shown && { ...shown, cleared: true })
  }

  // While a notice shows, keep looking; it goes by itself once it no longer holds.
  useEffect(() => {
    if (!notice || notice.cleared || notice.kind === 'left' || notice.kind === 'ended') return
    const { kind } = notice
    return watchConnection(() => recheckConnection(kind), () => {
      if (notice.atButton) holdProvider(screenRef.current, held)
      // A tap may have changed the message since this check began.
      setNotice((shown) => (shown === notice ? { ...notice, cleared: true } : shown))
    })
  }, [notice, recheckConnection])

  // The saved account keeps failing to come back: offer the way out under the message.
  useEffect(() => {
    if (canLeave && notice?.kind === 'reconnecting' && !notice.cleared && !notice.canLeave) showNotice({ ...notice, canLeave: true })
  }, [canLeave, notice])

  // The offline pill's room stays too, though the pill goes with the connection's return.
  const holding = notice !== null
  useLayoutEffect(() => (holding ? holdOfflineRoom() : undefined), [holding])

  useLayoutEffect(() => {
    if (isSheet) {
      if (notice && !notice.cleared && !notice.atButton) noticeRef.current?.scrollIntoView({ block: 'nearest' })
      return
    }
    const wasAt = stillAt.current
    stillAt.current = null
    if (wasAt === null || !screenRef.current || !stillRef.current) return
    fitNotice({
      screen: screenRef.current,
      button: stillRef.current,
      notice: notice && noticeRef.current,
      leave: leaveRef.current,
      mayGrow: notice?.kind === 'reconnecting' && !notice.canLeave,
      wasAt,
    })
    // Not on `save`: it is new whenever the app behind the sheet draws, such as on reconnecting.
  }, [notice, isSheet])

  // The sheet grows upwards from the bottom edge, and at large text it scrolls
  // instead. Scrolling by whatever the button moved keeps it under the finger.
  useLayoutEffect(() => {
    const was = held.current
    const sheet = was?.button.closest('.auth-card')
    if (!was || !sheet) return
    sheet.scrollTop += was.button.getBoundingClientRect().top - was.top
    // Under the pinned title it couldn't be read: put it under the button, and hold again.
    const message = sheet.querySelector('.auth-taken p')
    const pinned = sheet.querySelector('.auth-save-pinned')
    if (!messageBelow && message && pinned && message.getBoundingClientRect().top < pinned.getBoundingClientRect().bottom - 0.5) {
      setMessageBelow(true)
      return
    }
    held.current = null
  }, [takenProviders, notice, messageBelow])
  // Sent from the keyboard, "Please wait…" would be behind it. Scroll once the last answer has gone:
  // with it still there the button sits lower, and the form would stay that much too high (#890).
  useLayoutEffect(() => {
    if (busy && !tapped) stillRef.current?.scrollIntoView({ block: 'nearest' })
  }, [busy, tapped])
  // It can start behind the keyboard, or below the screen at large text (#890).
  useLayoutEffect(() => {
    if (error || info || tooSoon) saidRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error, info, tooSoon])
  // The same under the boxes, where large text puts it behind the keyboard (#931).
  useLayoutEffect(() => {
    if (confirmingEmail && (error || info)) codeSaidRef.current?.scrollIntoView({ block: 'nearest' })
  }, [confirmingEmail, error, info, codeAttempt, codeStatus])

  // The code screen starts at its top: at large text it would keep the form's scroll, with the title out of sight.
  useLayoutEffect(() => {
    if (!confirmingEmail || !screenRef.current) return
    const scroller = isSheet ? screenRef.current.querySelector('.auth-card') : screenRef.current
    if (!scroller) return
    scroller.scrollTop = 0
    // Again once the keyboard is up: the logo goes then, and what was scrolled for it would hide the address (#931).
    // `revealFocusedField` follows, and scrolls only as far as the boxes need.
    const root = document.documentElement
    let open = root.classList.contains('keyboard-open')
    const keyboard = new MutationObserver(() => {
      const was = open
      open = root.classList.contains('keyboard-open')
      if (open && !was) scroller.scrollTop = 0
    })
    keyboard.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => keyboard.disconnect()
  }, [confirmingEmail, isSheet])

  // A reset link that failed lands here, ready to send a new one.
  useEffect(() => {
    if (!resetLinkError) return
    setEmailOpen(true)
    setMode('forgot')
    setInfo('')
    setNotice(null)
    setError(resetLinkError)
    clearResetLinkError()
  }, [resetLinkError, clearResetLinkError])

  function switchMode(next: AuthMode) {
    setMode(next)
    setTooSoon(false)
    setFieldErrors({})
    setError('')
    setInfo('')
    setNotice(null)
    setCode('')
    setCodeStatus('idle')
  }

  /** The screen for the code that confirms the address in the form. */
  function askForCode(flow: EmailCodeFlow, from: 'signin' | 'signup') {
    const sentAt = emailCodeSentAt(flow, email.trim())
    switchMode('confirm')
    setConfirming({ flow, from, sent: sentAt !== null })
    waitToResend(sentAt === null ? 0 : secondsToWait(sentAt))
  }

  /** "Use a different email", on either code screen. What was typed is still in the form. */
  function changeEmail() {
    if (confirmingEmail) setEmailCodeOpen(false)
    // The address is taken and the app dropped its password: start the two empty.
    const startOver = savedNothing
    // Drawn within the tap, so the phone lets the Email field open the keyboard.
    flushSync(() => {
      switchMode(confirmingEmail ? confirming.from : 'forgot')
      if (!startOver) return
      setEmail('')
      setPassword('')
    })
    if (startOver) screenRef.current?.querySelector<HTMLInputElement>('[name="email"]')?.focus()
  }

  /** Shows why a request didn't go through. True when it did. */
  function wentThrough(result: WayInResult, atButton = false): boolean {
    if (result.status === 'ok') {
      setNotice(null)
      return true
    }
    if (result.status === 'error') {
      // A refused login keeps the hidden room: nothing under the buttons may shift.
      if (notice && !(save && result.message === IDENTITY_ALREADY_USED)) showNotice(null)
      setError(result.message)
      return false
    }
    showNotice({ kind: result.status, guest: result.guest, canLeave: result.canLeave, atButton })
    return false
  }

  async function handleVerifyCode(value: string) {
    if (codeStatus === 'checking' || value.length !== RESET_CODE_LENGTH) return
    setError('')
    setInfo('')
    hushNotice()
    setCodeStatus('checking')
    // The code signs in to that account, so a guest's wines come along as with signing in.
    if (!confirmingEmail || confirming.flow === 'signup') save?.onBeforeSignIn()
    const result: Awaited<ReturnType<typeof verifyEmailCode>> = confirmingEmail
      ? await verifyEmailCode(confirming.flow, email.trim(), value)
      : await verifyResetCode(email.trim(), value)
    if (result.newCode) {
      setCodeStatus('idle')
      saySent()
      return
    }
    if (!wentThrough(result)) {
      // A new address keeps its digits when only the connection or the server failed.
      const wrong = result.status === 'error' && (!confirmingEmail || result.message === RESET_CODE_FAILED || result.message === CODE_SAVED_NOTHING)
      setCodeStatus(wrong ? 'wrong' : 'idle')
      if (wrong) setCodeAttempt((n) => n + 1)
      if (wrong && confirmingEmail) setCode('')
      // While the boxes are still there: taken away with the focus, some phones leave the keyboard up.
      if (result.status === 'error' && result.message === CODE_SAVED_NOTHING) dismissKeyboard()
    }
    // On success the new-password screen or the cellar takes over.
  }

  async function handleResendCode() {
    setError('')
    setInfo('')
    hushNotice()
    if (!confirmingEmail) setCode('')
    setCodeStatus('idle')
    setResending(true)
    const result = confirmingEmail
      ? await sendEmailCode(confirming.flow, email.trim())
      : await sendPasswordReset(email.trim())
    setResending(false)
    if (wentThrough(result)) saySent()
  }

  function saySent() {
    setCode('')
    setConfirming((was) => ({ ...was, sent: true }))
    setInfo('A new code is on its way.')
    waitToResend(CODE_WAIT_SECONDS)
  }

  useEffect(() => {
    function onReferral() {
      const code = loadRememberedReferralCode()
      if (!code) return
      setReferralCode(code)
      setNotice(null)
      // The account is made already: only its code is missing.
      setMode((shown) => (shown === 'confirm' ? shown : 'signup'))
      setEmailOpen(true)
    }
    window.addEventListener(REFERRAL_CAPTURED_EVENT, onReferral)
    return () => window.removeEventListener(REFERRAL_CAPTURED_EVENT, onReferral)
  }, [])

  useEffect(() => {
    function onOAuthSuccess() {
      setBusy(false)
    }
    function onOAuthError(event: Event) {
      setBusy(false)
      const message = String((event as CustomEvent<string>).detail ?? 'Sign in failed.')
      if (message === COULD_NOT_REACH) {
        setError('')
        holdProvider(screenRef.current, held)
        showNotice({ kind: 'offline', atButton: hasTaken.current })
        return
      }
      setError(message)
      if (message === IDENTITY_ALREADY_USED && isSheet) markTaken(lastProvider)
      else setNotice(null)
    }
    // The browser was closed.
    function onOAuthCancel() {
      setBusy(false)
      forgetTap()
    }
    window.addEventListener(OAUTH_SUCCESS_EVENT, onOAuthSuccess)
    window.addEventListener(OAUTH_ERROR_EVENT, onOAuthError)
    window.addEventListener(OAUTH_CANCEL_EVENT, onOAuthCancel)
    return () => {
      window.removeEventListener(OAUTH_SUCCESS_EVENT, onOAuthSuccess)
      window.removeEventListener(OAUTH_ERROR_EVENT, onOAuthError)
      window.removeEventListener(OAUTH_CANCEL_EVENT, onOAuthCancel)
    }
  }, [isSheet])

  /** Apple's sheet or the browser was closed without signing in: nothing is said. */
  function forgetTap() {
    // A "Sign in with …" button keeps its explanation, and any hidden room, so it stays where it was tapped.
    if (hasTaken.current) return
    holdProvider(screenRef.current, held)
    showNotice(null)
  }

  /** Its button now says "Sign in with …", and the message that explains it stays as long as that does. */
  function markTaken(provider: SignInProvider) {
    holdProvider(screenRef.current, held)
    hasTaken.current = true
    setMessageBelow(false)
    setError('')
    setTakenProviders((taken) => (taken.includes(provider) ? taken : [...taken, provider]))
  }

  /** Clears what the last tap left and marks this button as working. */
  function beginWayIn(button: WayInButton) {
    setError('')
    setInfo('')
    hushNotice()
    setTapped(button)
    setBusy(true)
  }

  async function handleOAuth(provider: SignInProvider) {
    beginWayIn(provider)
    lastProvider = provider
    const taken = takenProviders.includes(provider)
    if (taken) save?.onBeforeSignIn()
    const result = save && !taken ? await saveGuestWithOAuth(provider) : await signInWithOAuth(provider)
    if (result.status === 'error') {
      setBusy(false)
      if (result.message === APPLE_SIGN_IN_CANCELLED) {
        forgetTap()
        return
      }
      wentThrough(result)
      if (result.message === IDENTITY_ALREADY_USED && save) markTaken(provider)
      return
    }
    if (result.status !== 'ok') {
      setBusy(false)
      setError('')
      holdProvider(screenRef.current, held)
      wentThrough(result, hasTaken.current)
      return
    }
    // The browser flow finishes later, from the deep link; Apple's native sheet is done now.
    if (!isNativeApp() || (provider === 'apple' && hasNativeAppleSignIn())) {
      setBusy(false)
    }
  }

  function clearFieldError(field: AuthField) {
    if (fieldErrors[field]) setFieldErrors(({ [field]: _gone, ...rest }) => rest)
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (mode === 'code' || mode === 'confirm' || busy) return
    const invalid = authFieldErrors({ mode, displayName, email, password })
    setFieldErrors(invalid)
    const first = (['displayName', 'email', 'password'] as const).find((field) => invalid[field])
    if (first) {
      e.currentTarget.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
      return
    }
    setError('')
    setInfo('')
    setTooSoon(false)
    hushNotice()
    setTapped(null)
    setBusy(true)
    if (mode === 'forgot') {
      const result = await sendPasswordReset(email.trim())
      setBusy(false)
      if (!wentThrough(result)) return
      switchMode('code')
      waitToResend(CODE_WAIT_SECONDS)
      return
    }
    if (mode === 'signup' && save) {
      const { error: err, needsConfirmation, waitSeconds } = await saveGuestWithEmail(
        email.trim(),
        password,
        displayName.trim(),
      )
      setBusy(false)
      if (waitSeconds) {
        waitToResend(waitSeconds)
        setTooSoon(true)
        return
      }
      if (err) {
        setError(err)
        return
      }
      if (needsConfirmation) askForCode('guest_save', 'signup')
      return
    }
    if (mode === 'signin' && save) save.onBeforeSignIn()
    if (mode === 'signup') {
      const result = await signUp(
        email.trim(),
        password,
        displayName.trim(),
        referralCode.trim(),
      )
      setBusy(false)
      if (!wentThrough(result)) return
      // Without a confirmation step, sign-up has already signed them in.
      if (result.needsConfirmation) askForCode('signup', 'signup')
      return
    }
    const result = await signIn(email.trim(), password)
    setBusy(false)
    if (result.status === 'error' && result.message === EMAIL_NOT_CONFIRMED) askForCode('signup', 'signin')
    else wentThrough(result)
  }

  async function handleGuest(event: MouseEvent<HTMLButtonElement>) {
    // Two lines at large text, and "Connecting…" is one: keep the height, or every button moves.
    event.currentTarget.style.minHeight = `${event.currentTarget.offsetHeight}px`
    beginWayIn('guest')
    const result = await continueAsGuest()
    setBusy(false)
    wentThrough(result)
  }

  async function handleUseAnother() {
    const left = await leaveSavedAccount(() => setLeaving(true))
    setLeaving(false)
    if (left) showNotice({ kind: 'left' })
  }

  function wayInLabel(button: WayInButton, label: string) {
    return busy && tapped === button ? 'Connecting…' : label
  }

  // Its own words, kept while it fades from a tap.
  const [endedText] = useState(endedNotice)
  const noticeText = notice?.kind === 'ended' ? endedText : notice && wayInNoticeText(notice.kind, Boolean(save), notice.guest)
  const useAnother = notice?.canLeave && (
    // Gone while the server doesn't answer. Hidden, it keeps its room like the message.
    <button
      ref={leaveRef}
      type="button"
      className={`link-btn auth-use-another${notice.cleared || !canLeave ? ' auth-notice-room' : ''}`}
      disabled={leaving}
      onClick={() => void handleUseAnother()}
    >
      {leaving ? 'Connecting…' : 'Use another account'}
    </button>
  )
  // Always on the page, so a screen reader announces what appears in it. Empty, it takes no room.
  const noticeSlot = (
    <>
      <div ref={noticeRef} className="auth-notice" role="status">
        {notice && !notice.atButton && !notice.cleared && <p className="auth-info">{noticeText}</p>}
        {notice && !notice.atButton && notice.cleared && <div className="auth-info auth-notice-room">{noticeText}</div>}
      </div>
      {!notice?.atButton && useAnother}
    </>
  )

  // The save sheet's one message by its provider buttons: why a button reads
  // "Sign in with …", or for as long as a tap on one can't get through, why not.
  // Next to the newest such button; with both, between them.
  const messageAt = (takenProviders.includes('google') ? 1 : 0) + (messageBelow ? 1 : 0)
  // The email form saying it can't get through, as a notice or as its error.
  const offlineInForm = (notice !== null && !notice.cleared) || error === COULD_NOT_REACH
  const providerMessage = takenProviders.length > 0 && (
    <>
      {/* A new line for each refused login, so the second is announced too. */}
      <Fragment key={takenProviders.length}>
        {notice?.atButton && !notice.cleared ? (
          <p id={TAKEN_MESSAGE_ID} className="auth-info">{noticeText}</p>
        ) : (
          // One message offline: hidden, keeping its room, while the form says so.
          <p id={TAKEN_MESSAGE_ID} className={`auth-info${offlineInForm ? ' auth-notice-room' : ''}`}>{IDENTITY_ALREADY_USED}</p>
        )}
      </Fragment>
      {notice?.atButton && useAnother}
    </>
  )

  // On a phone, email is a step after the welcome choices; give it a way back.
  const canGoBack = phone && emailOpen && !save && !normalizeReferralCode(referralCode)

  // The save sheet slides down when closed by hand, and drags down to close.
  // A code being checked or sent again may never be answered, so on a code screen the ways out stay on and
  // don't ask (#696). "Use a different email" leads back to what was typed, and there they ask all the same.
  const waiting = resending || codeStatus === 'checking'
  // On the code screen everything has been sent, and a card leads back to it.
  const unsent = () => !confirmingEmail && [displayName, email, password, code].some((text) => text !== '')
  const saveSheet = useSheetDismiss({
    onClose: () => save?.onClose(),
    locked: busy || codeStatus === 'checking',
    canClose: async () => !busy && ((waiting && enteringCode) || !unsent() || askDiscard()),
  })
  useTabTap(
    save
      ? {
          close: save.onClose,
          slideClose: () => void saveSheet.close(true),
          busy: () => busy || waiting,
          unsaved: () => !saveSheet.closing && unsent(),
        }
      : null,
  )

  function backToChoices() {
    if (confirmingEmail) setEmailCodeOpen(false)
    setEmailOpen(false)
    switchMode('signin')
  }

  return (
    <div
      ref={screenRef}
      className={`auth-screen${save ? ` auth-save${saveSheet.closingClass}` : ' auth-welcome'}${phone && showEmail && !save ? ' auth-email-step' : ''}${phone && !showEmail && !save ? ' auth-choices' : ''}${confirmingEmail ? ' auth-confirm' : ''}`}
      role={save ? 'dialog' : undefined}
      aria-modal={save ? true : undefined}
      aria-labelledby={save ? 'auth-save-title' : undefined}
    >
      {save && (
        <div
          className="auth-save-scrim"
          aria-hidden="true"
          onClick={() => void saveSheet.close()}
        />
      )}
      <div className="auth-card" ref={save ? saveSheet.sheetRef : undefined}>
        {save && (
          // Pinned, so Close and the title stay in reach when the sheet scrolls.
          <div className="auth-save-pinned">
            <div className="auth-save-header" {...saveSheet.dragHandleProps}>
              <span className="auth-save-grabber" aria-hidden="true" />
              <CloseButton onClick={() => void saveSheet.close()} disabled={busy} />
            </div>
            <h1 id="auth-save-title">Save your account</h1>
          </div>
        )}
        {canGoBack && (
          <div className="auth-back">
            <BackButton label="Back" onClick={backToChoices} />
          </div>
        )}
        {save ? (
          !confirmingEmail && <div className="auth-save-intro">
            <p>{save.reason}</p>
          </div>
        ) : (
        <div className="auth-brand">
          <DecantiLogo context="auth" wordmark />
          {!showThemeLogo && <h1 className="brand-wordmark auth-wordmark">{APP_NAME}</h1>}
          {/* On the welcome screen only; the email forms need the room. */}
          {!showEmail && <p className="auth-tagline">{APP_TAGLINE}</p>}
        </div>
        )}

        <div className="auth-commit">
          {/* For as long as the file waits. Not a toast: that covered the email form (#940). */}
          {!save && !alone && (
            <div className="auth-shared-file" role="status">
              {sharedFile && <p className="auth-info">{SHARED_FILE_WORDS.signedOut}</p>}
            </div>
          )}
          {!save && !showEmail && noticeSlot}
          {configError && <p className="form-error auth-config-error">{configError}</p>}

          {!alone && (
            <div className="auth-oauth">
              {/* Each place is on the page from the start and never moves: a screen reader may not
                  announce a region that arrives together with its text. */}
              {PROVIDERS_AND_PLACES.map((provider) => typeof provider === 'number' ? (
                save && <div key={provider} className="auth-taken" role="status">{provider === messageAt && providerMessage}</div>
              ) : (
                <ProviderButton
                  key={provider}
                  provider={provider}
                  signIn={Boolean(save) && takenProviders.includes(provider)}
                  describedBy={TAKEN_MESSAGE_ID}
                  connecting={busy && tapped === provider}
                  disabled={busy}
                  onClick={() => void handleOAuth(provider)}
                />
              ))}
            </div>
          )}

          {showEmail && enteringCode ? (
            <>
              {!savedNothing && (
                <div className="auth-reset-intro">
                  <h2>Enter the code</h2>
                  {confirmingEmail && !confirming.sent ? (
                    <p>{EMAIL_NOT_CONFIRMED}</p>
                  ) : (
                    <p>
                      We emailed a {RESET_CODE_LENGTH}-digit code to <span className="auth-reset-email">{email.trim()}</span>.{' '}
                      {confirmingEmail ? 'It can take a minute; check spam too.' : 'Tapping the link in the email works too.'}
                    </p>
                  )}
                  {/* Always there for a new account, so it doesn't say whether this address has one. Above the boxes: the keyboard is up. */}
                  {confirmingEmail && confirming.flow === 'signup' && confirming.from === 'signup' && (
                    <p>Already have an account with this email? No code is sent: sign in, or use Apple or Google.</p>
                  )}
                </div>
              )}
              <form
                className="auth-form auth-code-form"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleVerifyCode(code)
                }}
              >
                {!savedNothing && (
                  <ResetCodeField
                    value={code}
                    onChange={(next) => {
                      setCode(next)
                      if (codeStatus === 'wrong' || confirmingEmail) {
                        setCodeStatus('idle')
                        setError('')
                      }
                    }}
                    onComplete={(next) => void handleVerifyCode(next)}
                    status={codeStatus}
                    attempt={codeAttempt}
                    describedBy={error ? 'auth-code-error' : undefined}
                  />
                )}
                <div ref={codeSaidRef} className="auth-code-said">
                  <div className="auth-code-status" aria-live="polite">
                    {codeStatus === 'checking' ? (
                      <p className="auth-info">Checking…</p>
                    ) : error ? (
                      <p id="auth-code-error" className="form-error">{error}</p>
                    ) : info ? (
                      <p className="auth-info">{info}</p>
                    ) : null}
                  </div>
                  {/* A full code that wasn't refused: the connection failed, and the phone's number pad has no Go key. */}
                  {confirmingEmail && codeStatus === 'idle' && code.length === RESET_CODE_LENGTH && (
                    <button type="submit" className="btn primary auth-submit">
                      Try again
                    </button>
                  )}
                  {savedNothing && (
                    <button
                      ref={startOverRef}
                      type="button"
                      className="btn primary auth-submit"
                      aria-describedby="auth-code-error"
                      onClick={changeEmail}
                    >
                      Use a different email
                    </button>
                  )}
                </div>
                {!savedNothing && (
                  <button
                    ref={stillRef}
                    type="button"
                    className="link-btn auth-resend auth-code-resend"
                    disabled={resending || resendWait > 0 || codeStatus === 'checking'}
                    onClick={() => void handleResendCode()}
                  >
                    {resending ? 'Sending…' : resendWait > 0 ? `Send a new code (${resendWait}s)` : 'Send a new code'}
                  </button>
                )}
                {noticeSlot}
              </form>
              {!savedNothing && (
                <button
                  type="button"
                  className="link-btn auth-toggle"
                  disabled={codeStatus === 'checking'}
                  onClick={changeEmail}
                >
                  Use a different email
                </button>
              )}
            </>
          ) : showEmail ? (
            <>
              {mode === 'forgot' ? (
                <div className="auth-reset-intro">
                  <h2>Reset your password</h2>
                  <p>Enter your account email. We'll send a code to choose a new password.</p>
                </div>
              ) : (
                <div className="auth-divider" aria-hidden="true">
                  <span>or use email</span>
                </div>
              )}

              <form
                className={`auth-form${save ? ' notice-above' : ''}`}
                noValidate
                onSubmit={handleSubmit}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                  if (!isTextField(e.target) || e.target instanceof HTMLTextAreaElement) return
                  if (focusNextTextField(e.target, e.currentTarget)) e.preventDefault()
                }}
              >
                {mode === 'signup' && (
                  <label className={`field${fieldErrors.displayName ? ' has-error' : ''}`}>
                    <span>Display name</span>
                    <input
                      type="text"
                      name="displayName"
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value)
                        clearFieldError('displayName')
                      }}
                      aria-invalid={fieldErrors.displayName ? true : undefined}
                      aria-describedby={fieldErrors.displayName ? 'auth-name-error' : undefined}
                      autoComplete="nickname"
                      enterKeyHint="next"
                      placeholder="How friends will see you"
                      minLength={2}
                      maxLength={40}
                      required
                    />
                    {fieldErrors.displayName && (
                      <span id="auth-name-error" className="field-error">
                        {fieldErrors.displayName}
                      </span>
                    )}
                  </label>
                )}
                <label className={`field${fieldErrors.email ? ' has-error' : ''}`}>
                  <span>Email</span>
                  <input
                    type="email"
                    name="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      clearFieldError('email')
                    }}
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint={mode === 'forgot' ? 'send' : 'next'}
                    required
                    aria-invalid={fieldErrors.email ? true : undefined}
                    aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                  />
                  {fieldErrors.email && (
                    <span id="auth-email-error" className="field-error">
                      {fieldErrors.email}
                    </span>
                  )}
                </label>
                {mode === 'signup' && !save && (
                  <label className="field">
                    <span>Invite code</span>
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => {
                        setReferralCode(e.target.value)
                        if (normalizeReferralCode(e.target.value)) {
                          rememberReferralCode(e.target.value)
                        } else if (!e.target.value.trim()) clearRememberedReferralCode()
                      }}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      placeholder="Optional"
                      maxLength={16}
                    />
                  </label>
                )}
                {mode !== 'forgot' && (
                  <label className={`field${fieldErrors.password ? ' has-error' : ''}`}>
                    <span>Password</span>
                    <input
                      type="password"
                      name="password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value)
                        clearFieldError('password')
                      }}
                      aria-invalid={fieldErrors.password ? true : undefined}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      enterKeyHint="go"
                      minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                      required
                      aria-describedby={
                        [fieldErrors.password && 'auth-password-error', mode === 'signup' && !fieldErrors.password && 'auth-password-hint']
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                    />
                    {fieldErrors.password && (
                      <span id="auth-password-error" className="field-error">
                        {fieldErrors.password}
                      </span>
                    )}
                    {mode === 'signup' && !fieldErrors.password && (
                      <span id="auth-password-hint" className="auth-field-hint">
                        At least {MIN_PASSWORD_LENGTH} characters
                      </span>
                    )}
                  </label>
                )}
                {mode === 'signin' && (
                  <button
                    type="button"
                    className="link-btn auth-forgot"
                    onClick={() => switchMode('forgot')}
                  >
                    Forgot password?
                  </button>
                )}
                {error && <p ref={saidRef} className="form-error">{error}</p>}
                {tooSoon && (
                  <p ref={saidRef} className="form-error">
                    We can send one email a minute.{' '}
                    {resendWait > 0 ? `Try again in ${resendWait} ${resendWait === 1 ? 'second' : 'seconds'}.` : 'You can try again now.'}
                  </p>
                )}
                {info && <p ref={saidRef} className="auth-info">{info}</p>}
                <button ref={stillRef} type="submit" className="btn primary auth-submit" disabled={busy}>
                  {busy && !tapped
                    ? 'Please wait…'
                    : mode === 'signup'
                      ? save
                        ? 'Save account'
                        : 'Create account'
                      : mode === 'forgot'
                        ? 'Send code'
                        : 'Sign in'}
                </button>
                {noticeSlot}
              </form>

              <button
                type="button"
                className="link-btn auth-toggle"
                onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
              >
                {mode === 'signin'
                  ? save
                    ? 'New here? Save this account instead'
                    : 'Need an account? Sign up'
                  : mode === 'forgot'
                    ? 'Back to sign in'
                    : 'Already have an account? Sign in'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn oauth"
              disabled={busy}
              onClick={() => {
                setNotice(null)
                setEmailOpen(true)
              }}
            >
              Continue with email
            </button>
          )}

          {!save && !alone && (
            <button ref={showEmail ? undefined : stillRef} type="button" className="link-btn auth-guest" disabled={busy} onClick={(event) => void handleGuest(event)}>
              {wayInLabel('guest', 'Try it first, no account needed')}
            </button>
          )}
          {!save && !showEmail && error && <p className="form-error">{error}</p>}
          {save && !showEmail && error && <p ref={saidRef} className="form-error" role="alert">{error}</p>}
          {save && !showEmail && noticeSlot}
          {save && (
            <button
              type="button"
              className="link-btn auth-not-now"
              disabled={busy}
              onClick={() => void saveSheet.close()}
            >
              Not now
            </button>
          )}

          <p className="auth-legal">
            <LegalDocLink file="privacy.html">Privacy policy</LegalDocLink>
            <LegalDocLink file="terms.html">Terms of use</LegalDocLink>
          </p>
        </div>
      </div>
    </div>
  )
}
