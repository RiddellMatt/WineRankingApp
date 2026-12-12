/**
 * Builds the PostHog `$exception` event an edge function sends when it fails,
 * so server errors land in PostHog error tracking next to the app's own.
 *
 * Server errors are sent under one shared distinct id with no person profile
 * and no user id: they're for noticing that something broke, not for tracking
 * who it broke for. The opt-out in the app therefore doesn't need checking.
 */
export const SERVER_ERROR_DISTINCT_ID = 'decanti-edge-functions'

/** Longest error message kept, so a huge upstream body can't bloat events. */
const MAX_MESSAGE = 500

export function serverErrorEvent(
  fn: string,
  err: unknown,
  context: Record<string, string | number | boolean> = {},
): { event: '$exception'; distinct_id: string; properties: Record<string, unknown> } {
  const type = err instanceof Error ? err.name || 'Error' : 'Error'
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : hasMessage(err)
          ? err.message
          : safeJson(err)
  const value = `${fn}: ${raw || 'unknown error'}`.slice(0, MAX_MESSAGE)
  return {
    event: '$exception',
    distinct_id: SERVER_ERROR_DISTINCT_ID,
    properties: {
      ...context,
      function: fn,
      platform: 'server',
      app_env: 'release',
      $process_person_profile: false,
      $exception_level: 'error',
      $exception_list: [
        { type, value, mechanism: { handled: true, synthetic: !(err instanceof Error) } },
      ],
    },
  }
}

/** Supabase and Postgrest errors are plain objects with a message. */
function hasMessage(value: unknown): value is { message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { message?: unknown }).message === 'string'
  )
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
