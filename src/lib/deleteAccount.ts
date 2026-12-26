import { FunctionsHttpError, type User } from '@supabase/supabase-js'
import { clearLocalAccountData } from './clearLocalAccount'
import { invokeEdgeFunction } from './invokeEdgeFunction'

interface DeleteAccountPayload {
  ok?: boolean
  /** Only for an account with an Apple login, from a server that knows about it (#615). */
  appleAccess?: 'removed' | 'not_removed'
  error?: string
}

/** Nobody answered, so the account may be gone: this never says that nothing was deleted (#662). */
export const DELETE_UNCONFIRMED = "We couldn't confirm your account was deleted. Check your connection and try again."
/** A deletion that went through, but whose answer was lost, ends the session too. */
export const DELETE_SIGNED_OUT = "We couldn't confirm your sign-in. Your account may already be deleted. Sign out, then sign in again to check."
export const DELETE_FAILED = "Couldn't delete your account. Please try again."

/** After either of these, nobody knows whether the account is gone. */
export const mayBeDeleted = (message: string) => message === DELETE_UNCONFIRMED || message === DELETE_SIGNED_OUT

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

async function messageFromFunctionError(error: Error): Promise<string> {
  if (!(error instanceof FunctionsHttpError)) return NO_ANSWER.includes(error.name) ? DELETE_UNCONFIRMED : DELETE_FAILED
  const response = error.context as Response
  const { status } = response
  if (status === 401) return DELETE_SIGNED_OUT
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

/** Whether to show Apple's sheet before deleting. The server looks for itself. */
export function hasAppleLogin(user: Pick<User, 'identities' | 'app_metadata'> | null): boolean {
  return Boolean(
    user?.identities?.some((identity) => identity.provider === 'apple') || user?.app_metadata?.providers?.includes('apple'),
  )
}

/** For the welcome screen, once: the account is gone, but Apple wasn't told. */
export const APPLE_ACCESS_LEFT =
  'Your account was deleted. Your Apple Account may still list Decanti. To remove it, open Settings on an iPhone or iPad and tap your name, or sign in at account.apple.com and go to Sign-In & Security. Then choose Sign in with Apple and remove Decanti.'

/**
 * Deletes the signed-in account on the server, then drops the on-device cellar
 * copy. `code` is Apple's, when the person confirmed. Resolves with what to say
 * afterwards, if anything. `deleteFailureMessage` words what it throws.
 */
export async function deleteMyAccount(apple: { login: boolean; code?: string }): Promise<string | undefined> {
  const { data, error } = await invokeEdgeFunction<DeleteAccountPayload>('delete-account', {
    confirm: 'DELETE',
    ...(apple.code && { appleCode: apple.code }),
  })

  if (error) {
    console.error('Account deletion failed:', error)
    throw new DeleteAccountError(await messageFromFunctionError(error))
  }

  if (data?.error && typeof data.error === 'string') throw new DeleteAccountError(data.error)
  if (!data?.ok) throw new Error('delete-account answered without ok')

  clearLocalAccountData()
  void import('./howWasIt').then((m) => m.cancelAllHowWasIt())
  // A server from before #615 doesn't say: then nothing was removed from Apple.
  const left = data.appleAccess ? data.appleAccess !== 'removed' : apple.login
  return left ? APPLE_ACCESS_LEFT : undefined
}
