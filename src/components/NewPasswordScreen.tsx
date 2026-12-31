import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { APP_NAME } from '../brand'
import { DecantiLogo, usesThemeWordmarkLogo } from './DecantiLogo'
import { showError } from '../lib/feedback'
import { signOutOfPush } from '../lib/pushNotifications'
import { GUEST_FAILED } from '../lib/supabaseConfig'
import { MIN_PASSWORD_LENGTH } from '../lib/passwordRule'
import { useAppTheme } from '../lib/useAppTheme'

/** Opens signed in, before the rest of the app: after a password reset link or code, or when a sign-up code is in and the password isn't set (#931). */
export function NewPasswordScreen() {
  const theme = useAppTheme()
  const showThemeLogo = usesThemeWordmarkLogo(theme)
  const { user, updatePassword, finishPasswordRecovery, passwordRecovery, passwordPending, signOut } = useAuth()
  // Not after a reset: that one was asked for.
  const afterSignUp = passwordPending && !passwordRecovery
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const err = await updatePassword(password)
    setBusy(false)
    if (err) {
      setError(err)
      return
    }
    setSaved(true)
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <DecantiLogo context="auth" wordmark />
          {!showThemeLogo && <h1 className="brand-wordmark auth-wordmark">{APP_NAME}</h1>}
        </div>

        <div className="auth-commit">
          {saved ? (
            <>
              <div className="auth-reset-intro">
                <h2>Password saved</h2>
                <p>Use your new password next time you sign in with email.</p>
              </div>
              <button type="button" className="btn primary auth-submit" onClick={finishPasswordRecovery}>
                Continue to {APP_NAME}
              </button>
            </>
          ) : (
            <>
              <div className="auth-reset-intro">
                <h2>{afterSignUp ? 'Set your password' : 'Choose a new password'}</h2>
                {afterSignUp && <p>Your email is confirmed. Enter a password to finish. The one you just chose is fine.</p>}
                {user?.email && <p>For {user.email}</p>}
              </div>

              <form className="auth-form" onSubmit={handleSubmit}>
                <label className="field">
                  <span>New password</span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="done"
                    minLength={MIN_PASSWORD_LENGTH}
                    required
                    autoFocus
                    aria-describedby="new-password-hint"
                  />
                  <span id="new-password-hint" className="auth-field-hint">
                    At least {MIN_PASSWORD_LENGTH} characters
                  </span>
                </label>
                <button
                  type="button"
                  className="link-btn auth-forgot"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Hide password' : 'Show password'}
                </button>
                {error && <p className="form-error">{error}</p>}
                <button type="submit" className="btn primary auth-submit" disabled={busy}>
                  {busy ? 'Please wait…' : 'Save password'}
                </button>
              </form>

              {passwordPending ? (
                <button type="button" className="link-btn auth-toggle" onClick={() => void signOutOfPush(() => signOut()).catch((err) => showError(GUEST_FAILED, err))}>
                  Sign out
                </button>
              ) : (
                <button type="button" className="link-btn auth-toggle" onClick={finishPasswordRecovery}>
                  Skip for now
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
