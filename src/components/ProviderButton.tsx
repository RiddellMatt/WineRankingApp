import googleG from '../assets/sign-in/google-g.png'
import { useAppTheme } from '../lib/useAppTheme'

/**
 * Apple's own files, fetched before a build and never committed
 * (src/assets/sign-in/README.md). Empty until then, and the app can't be built
 * for release like that (vite.config.ts). Never inlined, which would rewrite them.
 */
const appleLogos = import.meta.glob<string>('../assets/sign-in/apple/*.svg', { eager: true, query: '?url&no-inline', import: 'default' })

export type SignInProvider = 'apple' | 'google'

const NAMES: Record<SignInProvider, string> = { apple: 'Apple', google: 'Google' }

/**
 * "Continue with Apple" or "Continue with Google", drawn to each provider's own
 * brand rules rather than the theme's. `signIn` changes the title to "Sign in with …",
 * for a login that already has an account, which the text with the id `describedBy`
 * explains. Apple allows no other wording.
 */
export function ProviderButton({ provider, signIn, describedBy, connecting, disabled, onClick }: {
  provider: SignInProvider
  signIn: boolean
  describedBy: string
  connecting: boolean
  disabled: boolean
  onClick: () => void
}) {
  // The logo comes in black and in white, each on the colour the button has.
  const appleLogo = appleLogos[`../assets/sign-in/apple/apple-logo-${useAppTheme() === 'light' ? 'white' : 'black'}.svg`]
  const logo = provider === 'google' ? googleG : appleLogo
  return (
    <button type="button" className={`btn oauth provider ${provider}`} aria-describedby={signIn ? describedBy : undefined} disabled={disabled} onClick={onClick}>
      {logo ? <img className="oauth-logo" src={logo} alt="" decoding="sync" /> : <span className="oauth-logo-missing" aria-hidden="true" />}
      <span className="oauth-title">
        <span className={connecting ? 'is-waiting' : undefined}>
          {`${signIn ? 'Sign in' : 'Continue'} with `}
          <span className="oauth-name">{NAMES[provider]}</span>
        </span>
        {connecting && <span>Connecting…</span>}
      </span>
    </button>
  )
}
