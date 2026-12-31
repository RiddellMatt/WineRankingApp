import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import {
  cleanResetCode,
  isPasswordResetUrl,
  MOBILE_RESET_REDIRECT,
  parsePasswordResetParams,
  PASSWORD_RESET_PAGE,
  passwordResetRedirectUrl,
  RESET_CODE_LENGTH,
} from '../src/lib/passwordReset.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const config = await server.ssrLoadModule('/src/lib/supabaseConfig.ts')

test.after(async () => {
  await server.close()
})

test('reset emails send the app to the website page, and a browser back to itself', () => {
  assert.equal(PASSWORD_RESET_PAGE, 'https://decantiwine.com/reset-password.html')
  assert.equal(passwordResetRedirectUrl(true, 'capacitor://localhost'), PASSWORD_RESET_PAGE)
  assert.equal(passwordResetRedirectUrl(false, 'http://127.0.0.1:5173'), 'http://127.0.0.1:5173/')
})

test('reset links are read from the default and the custom email template', () => {
  assert.deepEqual(parsePasswordResetParams(`${MOBILE_RESET_REDIRECT}?code=abc`), {
    code: 'abc',
    tokenHash: null,
    error: null,
  })
  assert.deepEqual(
    parsePasswordResetParams(`${MOBILE_RESET_REDIRECT}?token_hash=pkce_123&type=recovery`),
    { code: null, tokenHash: 'pkce_123', error: null },
  )
  // A token for another kind of email is not a reset.
  assert.equal(parsePasswordResetParams(`${MOBILE_RESET_REDIRECT}?token_hash=x&type=signup`).tokenHash, null)
  assert.equal(
    parsePasswordResetParams(
      'http://127.0.0.1:5173/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    ).error,
    'Email link is invalid or has expired',
  )
  assert.ok(isPasswordResetUrl(`${MOBILE_RESET_REDIRECT}?code=abc`))
  assert.ok(!isPasswordResetUrl('com.northline.decanti://login-callback?code=abc'))
})

test('password reset errors read as plain sentences', () => {
  const cases: [string, RegExp][] = [
    ['Email link is invalid or has expired', /reset link didn't work/],
    ['otp_expired', /reset link didn't work/],
    ['invalid flow state, no valid flow state found', /reset link didn't work/],
    ['Auth session missing!', /reset link didn't work/],
    ['New password should be different from the old password.', /current password/],
    ['Password is known to be weak and easy to guess, please choose a different one.', /too easy to guess/],
    ['Password should be at least 8 characters.', /^Use at least 8 characters/],
    ['email rate limit exceeded', /Too many tries/],
    ['Email address not authorized', /couldn't send the email/],
    ['Error sending recovery email', /couldn't send the email/],
  ]
  for (const [raw, expected] of cases) {
    assert.match(config.friendlyPasswordResetError(raw), expected, raw)
  }
})

test('the reset page opens the app on both phones', () => {
  const html = read('public/reset-password.html')
  assert.match(html, /com\.northline\.decanti:\/\/reset-password/)
  assert.match(html, /intent:\/\/reset-password/)
  assert.match(html, /name="robots" content="noindex"/)
  const manifest = read('android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /android:host="reset-password"/)
  assert.match(read('scripts/configure-deeplinks.mjs'), /android:host="reset-password"/)
})

test('reset codes keep only digits, up to the code length', () => {
  assert.equal(RESET_CODE_LENGTH, 6)
  assert.equal(cleanResetCode('482913'), '482913')
  assert.equal(cleanResetCode(' 482 913 '), '482913')
  assert.equal(cleanResetCode('482-913'), '482913')
  assert.equal(cleanResetCode('48291355'), '482913')
  assert.equal(cleanResetCode('abc'), '')
})

test('a wrong or used reset code reads as a plain sentence', () => {
  assert.equal(config.friendlyResetCodeError('Token has expired or is invalid'), config.RESET_CODE_FAILED)
  assert.equal(config.friendlyResetCodeError('otp_expired'), config.RESET_CODE_FAILED)
  assert.doesNotMatch(config.friendlyResetCodeError('Token has expired or is invalid'), /token|otp/i)
})

test('the code step offers iOS autofill and checks the code itself', () => {
  const field = read('src/components/ResetCodeField.tsx')
  assert.match(field, /autoComplete="one-time-code"/)
  assert.match(field, /inputMode="numeric"/)
  const auth = read('src/context/AuthContext.tsx')
  assert.match(auth, /verifyOtp\(\{ email, token: code, type: 'recovery' \}\)/)
})
