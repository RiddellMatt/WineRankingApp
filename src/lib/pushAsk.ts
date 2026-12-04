export type PushAskDecision = 'unknown' | 'declined' | 'continued'

export type PushAskMoment = 'session-start' | 'invite' | 'add-friend'

const DECISION_KEY_PREFIX = 'decanti.push-ask.v1.'

export function pushAskStorageKey(userId: string): string {
  return `${DECISION_KEY_PREFIX}${userId}`
}

export function readPushAskDecision(userId: string): PushAskDecision {
  try {
    const value = localStorage.getItem(pushAskStorageKey(userId))
    if (value === 'declined' || value === 'continued') return value
  } catch {
    // Private mode. Ask again next time the storage API works.
  }
  return 'unknown'
}

export function writePushAskDecision(userId: string, decision: Exclude<PushAskDecision, 'unknown'>): void {
  try {
    localStorage.setItem(pushAskStorageKey(userId), decision)
  } catch {
    // The in-memory dialog can still close. A later invite may ask once more.
  }
}

/**
 * Signing in is not a subject. An invite or an email request is.
 * A decline, or a continue that already spent the explanation, is final.
 */
export function mayRequestPushPermission(input: {
  moment: PushAskMoment
  decision: PushAskDecision
}): boolean {
  if (input.moment === 'session-start') return false
  return input.decision === 'unknown'
}

export function pushAskSentence(name?: string): string {
  const who = name?.trim()
  if (!who) return "You'll be told when they accept, or when they log a wine with you."
  return `You'll be told when ${who} accepts, or when they log a wine with you.`
}
