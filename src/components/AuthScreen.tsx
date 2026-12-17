import { useState, useEffect, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { APP_NAME, APP_TAGLINE } from '../brand'
import { authFieldErrors, emailFormVisible, usePhoneAuthLayout, type AuthField } from '../lib/authEntry'
import { DecantiLogo, usesThemeWordmarkLogo } from './DecantiLogo'
import { LegalDocLink } from './LegalDocLink'
import { useAppTheme } from '../lib/useAppTheme'
import { OAUTH_ERROR_EVENT, OAUTH_SUCCESS_EVENT } from '../lib/mobileOAuth'
import { APPLE_SIGN_IN_CANCELLED, hasNativeAppleSignIn } from '../lib/appleSignIn'
import { focusNextTextField, isTextField } from '../lib/keyboardInset'
import { isNativeApp } from '../lib/platform'
import { EMAIL_NOT_CONFIRMED, IDENTITY_ALREADY_USED } from '../lib/supabaseConfig'
import { BackButton } from './BackButton'
import { AuthPreview } from './AuthPreview'
import { CloseButton } from './CloseButton'
import { ResetCodeField, type ResetCodeStatus } from './ResetCodeField'
import { RESET_CODE_LENGTH } from '../lib/passwordReset'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import {
  clearRememberedReferralCode,
  loadRememberedReferralCode,
  normalizeReferralCode,
  REFERRAL_CAPTURED_EVENT,
  rememberReferralCode,
} from '../lib/referrals'

/** Survives the trip to the system browser and back. */
let lastProvider: 'google' | 'apple' = 'apple'

type AuthMode = 'signin' | 'signup' | 'forgot' | 'code'

export interface SaveAccountOptions {
  /** Why we're asking now, in one sentence. */
  reason: string
  onClose: () => void
  /** Called before signing in to a different, existing account, so the guest's wines can come along. */
  onBeforeSignIn: () => void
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
    resendConfirmation,
    resetLinkError,
    clearResetLinkError,
    user,
    configError,
    continueAsGuest,
    saveGuestWithOAuth,
    saveGuestWithEmail,
  } = useAuth()
  const phone = usePhoneAuthLayout()
  const [referralCode, setReferralCode] = useState(loadRememberedReferralCode)
  const [emailOpen, setEmailOpen] = useState(() => Boolean(loadRememberedReferralCode()))
  // 'code': the reset email is sent, and its code is typed here.
  const [mode, setMode] = useState<AuthMode>(
    save || loadRememberedReferralCode() ? 'signup' : 'signin',
  )
  // The provider whose login already has an account, to offer signing in to it.
  const [takenProvider, setTakenProvider] = useState<'google' | 'apple' | null>(null)
  const showEmail = emailFormVisible({
    phone,
    emailOpened: emailOpen,
    hasReferral: Boolean(normalizeReferralCode(referralCode)),
  })
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AuthField, string>>>({})
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  // The address waiting on a confirmation link, so it can be sent again.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState('')
  const [resendWait, setResendWait] = useState(0)
  const [resending, setResending] = useState(false)
  const [code, setCode] = useState('')
  const [codeStatus, setCodeStatus] = useState<ResetCodeStatus>('idle')
  const [codeAttempt, setCodeAttempt] = useState(0)
  const resetting = mode === 'forgot' || mode === 'code'

  // Supabase allows one confirmation email a minute per address.
  useEffect(() => {
    if (resendWait <= 0) return
    const id = window.setTimeout(() => setResendWait((s) => s - 1), 1000)
    return () => window.clearTimeout(id)
  }, [resendWait])

  useEffect(() => {
    if (user && !save) setBusy(false)
  }, [user, save])

  // A reset link that failed lands here, ready to send a new one.
  useEffect(() => {
    if (!resetLinkError) return
    setEmailOpen(true)
    setMode('forgot')
    setInfo('')
    setError(resetLinkError)
    clearResetLinkError()
  }, [resetLinkError, clearResetLinkError])

  function switchMode(next: AuthMode) {
    setMode(next)
    setFieldErrors({})
    setError('')
    setInfo('')
    setUnconfirmedEmail('')
    setCode('')
    setCodeStatus('idle')
  }

  async function handleVerifyCode(value: string) {
    if (codeStatus === 'checking' || value.length !== RESET_CODE_LENGTH) return
    setError('')
    setInfo('')
    setCodeStatus('checking')
    // The code signs in to that account, so a guest's wines come along as with signing in.
    save?.onBeforeSignIn()
    const err = await verifyResetCode(email.trim(), value)
    if (err) {
      setCodeStatus('wrong')
      setCodeAttempt((n) => n + 1)
      setError(err)
    }
    // On success the new-password screen takes over.
  }

  async function handleResendCode() {
    setError('')
    setInfo('')
    setCode('')
    setCodeStatus('idle')
    setResending(true)
    const err = await sendPasswordReset(email.trim())
    setResending(false)
    if (err) {
      setError(err)
      return
    }
    setInfo('A new code is on its way.')
    setResendWait(60)
  }

  async function handleResend() {
    setError('')
    setInfo('')
    setResending(true)
    const err = await resendConfirmation(unconfirmedEmail)
    setResending(false)
    if (err) {
      setError(err)
      return
    }
    setInfo(`A new confirmation link is on its way to ${unconfirmedEmail}.`)
    setResendWait(60)
  }

  useEffect(() => {
    function onReferral() {
      const code = loadRememberedReferralCode()
      if (!code) return
      setReferralCode(code)
      setMode('signup')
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
      setError(message)
      if (message === IDENTITY_ALREADY_USED) setTakenProvider(lastProvider)
    }
    window.addEventListener(OAUTH_SUCCESS_EVENT, onOAuthSuccess)
    window.addEventListener(OAUTH_ERROR_EVENT, onOAuthError)
    return () => {
      window.removeEventListener(OAUTH_SUCCESS_EVENT, onOAuthSuccess)
      window.removeEventListener(OAUTH_ERROR_EVENT, onOAuthError)
    }
  }, [])

  async function handleOAuth(provider: 'google' | 'apple', signInInstead = false) {
    setError('')
    setInfo('')
    setBusy(true)
    lastProvider = provider
    if (signInInstead) save?.onBeforeSignIn()
    const err = save && !signInInstead ? await saveGuestWithOAuth(provider) : await signInWithOAuth(provider)
    if (err === APPLE_SIGN_IN_CANCELLED) {
      setBusy(false)
      return
    }
    if (err) {
      setBusy(false)
      setError(err)
      if (err === IDENTITY_ALREADY_USED) setTakenProvider(provider)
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
    if (mode === 'code') return
    const invalid = authFieldErrors({ mode, displayName, email, password })
    setFieldErrors(invalid)
    const first = (['displayName', 'email', 'password'] as const).find((field) => invalid[field])
    if (first) {
      e.currentTarget.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
      return
    }
    setError('')
    setInfo('')
    setUnconfirmedEmail('')
    setBusy(true)
    if (mode === 'forgot') {
      const err = await sendPasswordReset(email.trim())
      setBusy(false)
      if (err) {
        setError(err)
        return
      }
      switchMode('code')
      setResendWait(60)
      return
    }
    if (mode === 'signup' && save) {
      const { error: err, needsConfirmation } = await saveGuestWithEmail(
        email.trim(),
        password,
        displayName.trim(),
      )
      setBusy(false)
      if (err) {
        setError(err)
        return
      }
      if (needsConfirmation) {
        setInfo(`Open the link we sent to ${email.trim()} to finish saving your account.`)
      }
      return
    }
    if (mode === 'signin' && save) save.onBeforeSignIn()
    if (mode === 'signup') {
      const { error: err, needsConfirmation } = await signUp(
        email.trim(),
        password,
        displayName.trim(),
        referralCode.trim(),
      )
      setBusy(false)
      if (err) {
        setError(err)
        return
      }
      // Without a confirmation step, sign-up has already signed them in.
      if (needsConfirmation) {
        setInfo(
          `We sent a confirmation link to ${email.trim()}. Open it, then come back here and sign in.`,
        )
        setMode('signin')
        setUnconfirmedEmail(email.trim())
        setResendWait(60)
      }
      return
    }
    const err = await signIn(email.trim(), password)
    setBusy(false)
    if (err) setError(err)
    if (err === EMAIL_NOT_CONFIRMED) setUnconfirmedEmail(email.trim())
  }

  async function handleGuest() {
    setError('')
    setInfo('')
    setBusy(true)
    const err = await continueAsGuest()
    setBusy(false)
    if (err) setError(err)
  }

  // On a phone, email is a step after the welcome choices; give it a way back.
  const canGoBack = phone && emailOpen && !save && !normalizeReferralCode(referralCode)

  // The save sheet slides down when closed by hand, and drags down to close.
  const saveSheet = useSheetDismiss({ onClose: () => save?.onClose(), locked: busy || codeStatus === 'checking' })

  function backToChoices() {
    setEmailOpen(false)
    switchMode('signin')
  }

  return (
    <div
      className={`auth-screen${save ? ` auth-save${saveSheet.closingClass}` : ''}${phone && showEmail && !save ? ' auth-email-step' : ''}`}
      role={save ? 'dialog' : undefined}
      aria-modal={save ? true : undefined}
      aria-labelledby={save ? 'auth-save-title' : undefined}
    >
      {save && (
        <div
          className="auth-save-scrim"
          aria-hidden="true"
          onClick={busy ? undefined : () => void saveSheet.close()}
        />
      )}
      <div className="auth-card" ref={save ? saveSheet.sheetRef : undefined}>
        {save && (
          <div className="auth-save-header" {...saveSheet.dragHandleProps}>
            <span className="auth-save-grabber" aria-hidden="true" />
            <CloseButton onClick={() => void saveSheet.close()} disabled={busy} />
          </div>
        )}
        {canGoBack && (
          <div className="auth-back">
            <BackButton label="Back" onClick={backToChoices} />
          </div>
        )}
        {save ? (
          <div className="auth-save-intro">
            <h1 id="auth-save-title">Save your account</h1>
            <p>{save.reason}</p>
          </div>
        ) : (
        <div className="auth-brand">
          <DecantiLogo context="auth" wordmark />
          {!showThemeLogo && <h1 className="brand-wordmark auth-wordmark">{APP_NAME}</h1>}
          {/* On the welcome screen only; the email forms need the room. */}
          {!showEmail && <p className="auth-tagline">{APP_TAGLINE}</p>}
          {!showEmail && <AuthPreview />}
        </div>
        )}

        <div className="auth-commit">
          {configError && <p className="form-error auth-config-error">{configError}</p>}

          {!resetting && (
            <div className="auth-oauth">
              <button
                type="button"
                className="btn oauth apple"
                disabled={busy}
                onClick={() => handleOAuth('apple')}
              >
                Continue with Apple
              </button>
              <button
                type="button"
                className="btn oauth google"
                disabled={busy}
                onClick={() => handleOAuth('google')}
              >
                Continue with Google
              </button>
            </div>
          )}

          {save && takenProvider && (
            <button
              type="button"
              className="btn auth-signin-instead"
              disabled={busy}
              onClick={() => handleOAuth(takenProvider, true)}
            >
              Sign in with {takenProvider === 'apple' ? 'Apple' : 'Google'} instead
            </button>
          )}

          {showEmail && mode === 'code' ? (
            <>
              <div className="auth-reset-intro">
                <h2>Enter the code</h2>
                <p>
                  We emailed a {RESET_CODE_LENGTH}-digit code to <span className="auth-reset-email">{email.trim()}</span>.
                  Tapping the link in the email works too.
                </p>
              </div>
              <form
                className="auth-form auth-code-form"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleVerifyCode(code)
                }}
              >
                <ResetCodeField
                  value={code}
                  onChange={(next) => {
                    setCode(next)
                    if (codeStatus === 'wrong') {
                      setCodeStatus('idle')
                      setError('')
                    }
                  }}
                  onComplete={(next) => void handleVerifyCode(next)}
                  status={codeStatus}
                  attempt={codeAttempt}
                  describedBy={error ? 'auth-code-error' : undefined}
                />
                <div className="auth-code-status" aria-live="polite">
                  {codeStatus === 'checking' ? (
                    <p className="auth-info">Checking…</p>
                  ) : error ? (
                    <p id="auth-code-error" className="form-error">{error}</p>
                  ) : info ? (
                    <p className="auth-info">{info}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="link-btn auth-resend auth-code-resend"
                  disabled={resending || resendWait > 0 || codeStatus === 'checking'}
                  onClick={() => void handleResendCode()}
                >
                  {resending ? 'Sending…' : resendWait > 0 ? `Send a new code (${resendWait}s)` : 'Send a new code'}
                </button>
              </form>
              <button
                type="button"
                className="link-btn auth-toggle"
                disabled={codeStatus === 'checking'}
                onClick={() => switchMode('forgot')}
              >
                Use a different email
              </button>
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
                className="auth-form"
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
                      minLength={6}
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
                        At least 6 characters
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
                {error && <p className="form-error">{error}</p>}
                {info && <p className="auth-info">{info}</p>}
                {unconfirmedEmail && mode === 'signin' && (
                  <button
                    type="button"
                    className="link-btn auth-resend"
                    disabled={resending || resendWait > 0}
                    onClick={handleResend}
                  >
                    {resending
                      ? 'Sending…'
                      : resendWait > 0
                        ? `Resend confirmation email (${resendWait}s)`
                        : 'Resend confirmation email'}
                  </button>
                )}
                <button type="submit" className="btn primary auth-submit" disabled={busy}>
                  {busy
                    ? 'Please wait…'
                    : mode === 'signup'
                      ? save
                        ? 'Save account'
                        : 'Create account'
                      : mode === 'forgot'
                        ? 'Send code'
                        : 'Sign in'}
                </button>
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
              onClick={() => setEmailOpen(true)}
            >
              Continue with email
            </button>
          )}

          {!save && !resetting && (
            <button type="button" className="btn ghost auth-guest" disabled={busy} onClick={() => void handleGuest()}>
              Try it first, no account needed
            </button>
          )}
          {!save && !showEmail && error && <p className="form-error">{error}</p>}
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
