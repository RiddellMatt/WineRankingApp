import { FunctionsHttpError, type User } from '@supabase/supabase-js'
import { clearLocalAccountData } from './clearLocalAccount'
import { invokeEdgeFunction } from './invokeEdgeFunction'

interface DeleteAccountPayload {
  ok?: boolean
  /** Only for an account with an Apple login, from a server that knows about it (#615). */
  appleAccess?: 'removed' | 'not_removed'
  error?: string
}

async function messageFromFunctionError(error: Error): Promise<string> {
  if (error instanceof FunctionsHttpError && error.context) {
    const status = error.context.status
    try {
      const body = (await error.context.json()) as DeleteAccountPayload
      if (body?.error) return body.error
    } catch {
      // Body was empty or already read.
    }
    if (status === 404) return 'Account deletion is not available on this server yet.'
  }
  return error.message || 'Could not delete the account.'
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
 * afterwards, if anything.
 */
export async function deleteMyAccount(apple: { login: boolean; code?: string }): Promise<string | undefined> {
  const { data, error } = await invokeEdgeFunction<DeleteAccountPayload>('delete-account', {
    confirm: 'DELETE',
    ...(apple.code && { appleCode: apple.code }),
  })

  if (error) {
    throw new Error(await messageFromFunctionError(error))
  }

  if (data?.error) throw new Error(data.error)
  if (!data?.ok) throw new Error('Could not delete the account.')

  clearLocalAccountData()
  void import('./howWasIt').then((m) => m.cancelAllHowWasIt())
  // A server from before #615 doesn't say: then nothing was removed from Apple.
  const left = data.appleAccess ? data.appleAccess !== 'removed' : apple.login
  return left ? APPLE_ACCESS_LEFT : undefined
}
