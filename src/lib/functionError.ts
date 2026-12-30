import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'

interface FunctionErrorBody {
  error?: string
  code?: string
}

/** Shown when the request never reached Decanti's server. */
export const CONNECTION_ERROR_MESSAGE = "Couldn't connect. Check your connection and try again."

/** Shown when the server failed in a way the person can't fix. */
export const SERVICE_ERROR_MESSAGE = 'Something went wrong on our side. Try again in a moment.'

/**
 * Codes whose server message is written for people, so it can be shown as is.
 * Anything else (upstream errors, stack traces, setup notes) is replaced.
 */
const USER_FACING_CODES = new Set([
  'auth_required',
  'pro_required',
  'quota_exceeded',
  'rate_limited',
  'no_data',
  'bad_image',
])

/** Pull the JSON error body from a failed Edge Function invoke. */
export async function readFunctionError(
  error: Error,
  data: unknown,
): Promise<{ message: string; code?: string }> {
  if (data && typeof data === 'object') {
    const payload = data as FunctionErrorBody
    if (payload.error) {
      return { message: payload.error, code: payload.code }
    }
  }

  if (error instanceof FunctionsHttpError && error.context) {
    try {
      const body = (await error.context.json()) as FunctionErrorBody
      if (body?.error) {
        return { message: body.error, code: body.code }
      }
    } catch {
      // Response body wasn't JSON — fall through.
    }
    if (error.context.status === 404) {
      console.warn('Edge Function not found (404). Is it deployed?')
      return { message: SERVICE_ERROR_MESSAGE, code: 'not_configured' }
    }
  }

  if (error instanceof FunctionsFetchError) {
    console.warn('Edge Function request failed', error.context ?? error)
    return { message: CONNECTION_ERROR_MESSAGE, code: 'network_error' }
  }

  if (/failed to send a request to the edge function/i.test(error.message)) {
    console.warn('Edge Function request failed', error)
    return { message: CONNECTION_ERROR_MESSAGE, code: 'network_error' }
  }

  return { message: error.message }
}

/**
 * Nothing came back from the function itself: no answer, or one from a gateway
 * on the way. Whatever it was asked to do may have been done.
 */
export function wasNotAnswered(code: string | undefined): boolean {
  return code === undefined || code === 'network_error'
}

/**
 * The message to show for a failed scan: the server's own words when they are
 * meant for people, otherwise a plain sentence. The original goes to the console.
 */
export function scanErrorMessage(message: string, code?: string): string {
  if (code && USER_FACING_CODES.has(code)) return message
  if (code === 'network_error') return CONNECTION_ERROR_MESSAGE
  console.warn('Scan failed:', code ?? 'no code', message)
  return "Couldn't read that photo. Try again in a moment."
}

/** True when trying the same photo again could work. */
export function isRetryableScanError(code?: string): boolean {
  return !code || !USER_FACING_CODES.has(code)
}
