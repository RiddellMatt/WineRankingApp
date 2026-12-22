import googleG from '../assets/sign-in/google-g.png'

export type SignInProvider = 'apple' | 'google'

const NAMES: Record<SignInProvider, string> = { apple: 'Apple', google: 'Google' }

/**
 * "Continue with Apple" or "Continue with Google", drawn to each provider's own
 * brand rules rather than the theme's. `signIn` changes the title to "Sign in with …",
 * for a login that already has an account. Apple allows no other wording.
 */
export function ProviderButton({ provider, signIn, connecting, disabled, onClick }: {
  provider: SignInProvider
  signIn: boolean
  connecting: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className={`btn oauth provider ${provider}`} disabled={disabled} onClick={onClick}>
      {/* Google's own artwork (src/assets/sign-in/README.md). Apple's waits on its licence (#482). */}
      {provider === 'google' && <img className="oauth-logo" src={googleG} alt="" decoding="sync" />}
      <span className="oauth-title">
        <span className={connecting ? 'is-waiting' : undefined}>{`${signIn ? 'Sign in' : 'Continue'} with ${NAMES[provider]}`}</span>
        {connecting && <span>Connecting…</span>}
      </span>
    </button>
  )
}
