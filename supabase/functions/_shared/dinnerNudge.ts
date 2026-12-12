/**
 * The Friday "Out to dinner?" push (DEVELOPMENT_PLAN #29). An hourly job
 * sends it to people who switched it on, at 6pm on Friday in the phone's own
 * time zone, at most once per Friday per device.
 */
export const DINNER_NUDGE_WEEKDAY = 'Fri'
export const DINNER_NUDGE_HOUR = 18

export const DINNER_NUDGE_MESSAGE = {
  title: 'Out to dinner tonight?',
  body: 'Scan the wine list and see which bottle suits you best.',
}

/** A time zone the runtime knows, or null. Keeps junk out of the table. */
export function normalizeTimeZone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const zone = raw.trim()
  if (!zone || zone.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(zone)) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return zone
  } catch {
    return null
  }
}

/**
 * The local date (YYYY-MM-DD) to record when the nudge is due now for a
 * device in `timeZone`, or null when it isn't: not Friday 6pm there, or
 * already sent that Friday.
 */
export function dinnerNudgeDue(
  timeZone: string | null | undefined,
  now: Date,
  sentOn: string | null | undefined,
): string | null {
  const zone = normalizeTimeZone(timeZone)
  if (!zone) return null
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  if (parts.weekday !== DINNER_NUDGE_WEEKDAY || Number(parts.hour) !== DINNER_NUDGE_HOUR) return null
  const localDate = `${parts.year}-${parts.month}-${parts.day}`
  return sentOn === localDate ? null : localDate
}
