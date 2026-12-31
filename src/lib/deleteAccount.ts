import { FunctionsHttpError, type User } from '@supabase/supabase-js'
import { clearLocalAccountData } from './clearLocalAccount'
import { invokeEdgeFunction } from './invokeEdgeFunction'
import { handInBeforeDeleting } from './movedPhotos'
import { activeProgressUserId, watchForOtherAccounts } from './progressStorage'
import { getSavedAccount } from './supabase'

interface DeleteAccountPayload {
  ok?: boolean
  /** Only for an account with an Apple login, from a server that knows about it (#615). */
  appleAccess?: 'removed' | 'not_removed'
  error?: string
}

/** Nobody answered, so the account may be gone: this never says that nothing was deleted (#662). */
export const DELETE_UNCONFIRMED = "We couldn't confirm your account was deleted. Check your connection and try again."

/** How the person gets back in, which decides what they can do after a 401. */
export type DeleteLogin = 'guest' | 'email' | 'apple' | 'google'

const providerSignedOut = (provider: string) =>
  `We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in with ${provider}. If you get in, delete your account again, even if your cellar is empty.`
/**
 * A 401. A deletion that went through, but whose answer was lost, ends the
 * session too, so each says "may" and what to do next (#709). A guest has no
 * Sign out. Apple and Google make a new, empty account if the old one is gone.
 */
export const DELETE_SIGNED_OUT: Record<DeleteLogin, string> = {
  guest:
    "We couldn't confirm your sign-in. Your account may already be deleted. Connect to the internet, close Decanti completely and open it again. If your cellar opens, delete your account again. If it opens empty and you see this message again, your account is already gone.",
  email:
    "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in again. If you get in, delete your account again. If your email and password don't match, it's probably already gone.",
  apple: providerSignedOut('Apple'),
  google: providerSignedOut('Google'),
}
export const DELETE_FAILED = "Couldn't delete your account. Please try again."

/** After any of these, nobody knows whether the account is gone. */
export const mayBeDeleted = (message: string) => message === DELETE_UNCONFIRMED || Object.values(DELETE_SIGNED_OUT).includes(message)

/** Its message is written for the person deleting. Anything else thrown isn't. */
class DeleteAccountError extends Error {}

/** What the screen says after a failed deletion. The raw error only goes to the console. */
export function deleteFailureMessage(error: unknown): string {
  if (error instanceof DeleteAccountError) return error.message
  console.error('Account deletion failed:', error)
  return DELETE_FAILED
}

/** No whole answer came back: a dropped connection, the time limit, or a reply cut off partway. */
const NO_ANSWER = ['FunctionsFetchError', 'FunctionsRelayError', 'AbortError', 'TimeoutError', 'TypeError', 'SyntaxError']

async function messageFromFunctionError(error: Error, login: DeleteLogin): Promise<string> {
  if (!(error instanceof FunctionsHttpError)) return NO_ANSWER.includes(error.name) ? DELETE_UNCONFIRMED : DELETE_FAILED
  const response = error.context as Response
  const { status } = response
  if (status === 401) return DELETE_SIGNED_OUT[login]
  if (status === 404) return DELETE_FAILED
  // From the servers in front of the function, which may still be deleting.
  if (status >= 502 && status <= 504) return DELETE_UNCONFIRMED
  try {
    const body = (await response.json()) as DeleteAccountPayload | null
    if (body?.error && typeof body.error === 'string') return body.error
  } catch {
    // Not the function's own answer.
  }
  return status >= 500 ? DELETE_UNCONFIRMED : DELETE_FAILED
}

/**
 * With more than one login: Apple, else Google, else email. Apple also means
 * its sheet is shown before deleting; the server looks for itself.
 */
export function deleteLoginOf(user: Pick<User, 'identities' | 'app_metadata' | 'is_anonymous'> | null): DeleteLogin {
  const has = (provider: string) =>
    user?.identities?.some((identity) => identity.provider === provider) || user?.app_metadata?.providers?.includes(provider)
  if (has('apple')) return 'apple'
  if (has('google')) return 'google'
  return user?.is_anonymous ? 'guest' : 'email'
}

/** For the welcome screen, once: the account is gone, but Apple wasn't told. */
export const APPLE_ACCESS_LEFT =
  'Your account was deleted. Your Apple Account may still list Decanti. To remove it, open Settings on an iPhone or iPad and tap your name, or sign in at account.apple.com and go to Sign-In & Security. Then choose Sign in with Apple and remove Decanti.'

/**
 * Deletes the signed-in account on the server, then drops what this phone kept
 * of it, and of nobody else (#768). `code` is Apple's, when the person
 * confirmed. Resolves with what to say afterwards, if anything.
 * `deleteFailureMessage` words what it throws.
 */
export async function deleteMyAccount({ login, code }: { login: DeleteLogin; code?: string }): Promise<string | undefined> {
  // Asked now: the session can end before the answer comes (#877).
  const userId = activeProgressUserId()
  const othersOpened = watchForOtherAccounts(userId)
  // Nothing to send, nearly always: it is done when a guest's wines are added (#947).
  if (userId) await handInBeforeDeleting(userId)
  const { data, error } = await invokeEdgeFunction<DeleteAccountPayload>('delete-account', {
    confirm: 'DELETE',
    ...(code && { appleCode: code }),
  })

  if (error) {
    console.error('Account deletion failed:', error)
    throw new DeleteAccountError(await messageFromFunctionError(error, login))
  }

  if (data?.error && typeof data.error === 'string') throw new DeleteAccountError(data.error)
  if (!data?.ok) throw new Error('delete-account answered without ok')

  // Someone may have signed in this very moment, before any screen shows it.
  const saved = await getSavedAccount().catch(() => null)
  const others = othersOpened() || Boolean(saved && saved.id !== userId)
  clearLocalAccountData(userId, others)
  // The reminders don't say whose they are.
  if (!others) void import('./howWasIt').then((m) => m.cancelAllHowWasIt())
  // A server from before #615 doesn't say: then nothing was removed from Apple.
  const left = data.appleAccess ? data.appleAccess !== 'removed' : login === 'apple'
  return left ? APPLE_ACCESS_LEFT : undefined
}
