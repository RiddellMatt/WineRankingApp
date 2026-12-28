import { recordBadgeUnlockEvent, recordJourneyCompleteEvent } from './activityEventsDb'
import { fetchEarnedBadgeTiers, saveBadgeTier } from './badgeDb'
import { compareTiers, type BadgeTier } from './badges'
import { maxTierSnapshot, raisedTiers, type BadgeTierSnapshot, type BadgeUnlock } from './badgeUnlocks'
import { isNetworkError } from './feedback'
import { markJourneysComplete } from './journeyDb'
import { journeyById } from './journeys'
import { localProgressGeneration } from './progressReset'
import { SAVE_WAIT_MS, withTimeLimit } from './timeLimit'

/**
 * Sends what a cellar change earned to the account: journeys, badge tiers and
 * their friends-feed entries (#395).
 *
 * The server only takes a tier that fits what the account holds, so the order
 * matters: the wine first, then journeys (Pathfinder counts them), then tiers,
 * then the feed entries, which need their tier or journey stored. What is
 * refused or gets no answer waits in memory for the next wine sent or cellar
 * change; a tier refused in the progress sync gets one try of its own first
 * (#799). Nobody is told: the badge is already on this phone.
 */

export interface ProgressServer {
  /** Goes up when the account's progress is reset: what was earned before it no longer counts. */
  generation(userId: string): number
  markJourneys(userId: string, journeyIds: string[]): Promise<void>
  /** Null when there is nowhere to keep tiers. */
  fetchTiers(userId: string): Promise<BadgeTierSnapshot | null>
  /** False when the server refuses the tier. */
  saveTier(userId: string, badgeId: string, tier: BadgeTier): Promise<boolean>
  recordBadge(userId: string, unlock: BadgeUnlock): Promise<void>
  recordJourney(userId: string, journeyId: string): Promise<void>
}

const supabaseServer: ProgressServer = {
  generation: localProgressGeneration,
  markJourneys: markJourneysComplete,
  fetchTiers: fetchEarnedBadgeTiers,
  saveTier: saveBadgeTier,
  recordBadge: (userId, unlock) =>
    recordBadgeUnlockEvent(userId, {
      badge_id: unlock.id,
      badge_title: unlock.title,
      badge_icon: unlock.icon,
      tier: unlock.tier,
      previous_tier: unlock.previousTier,
    }),
  recordJourney: (userId, journeyId) => {
    const def = journeyById(journeyId)
    return recordJourneyCompleteEvent(userId, {
      journey_id: journeyId,
      journey_title: def?.title ?? journeyId,
      journey_icon: def?.icon ?? '🧭',
    })
  },
}

/** What one account has earned and not yet stored. */
interface Waiting {
  userId: string
  generation: number
  /** The tiers the account holds, as far as is known. */
  held: BadgeTierSnapshot
  earned: BadgeTierSnapshot
  /** Completed, not stored. Once stored they move to `journeyEntries`. */
  journeys: Set<string>
  journeyEntries: Set<string>
  /** Feed entries, by badge and tier. */
  unlocks: Map<string, BadgeUnlock>
  timer?: ReturnType<typeof setTimeout>
  running: boolean
  /** Asked for while running: once more after. */
  again: boolean
  /** Asked for while it couldn't start: when the send in its way ends. */
  owed: boolean
}

const hasWork = (w: Waiting) =>
  w.journeys.size > 0 || w.journeyEntries.size > 0 || w.unlocks.size > 0 || raisedTiers(w.earned, w.held).length > 0

/** `ready`: the account can be reached and none of its wines is on its way there. */
export function createProgressUpload(ready: (userId: string) => boolean, server: ProgressServer = supabaseServer) {
  let open: Waiting | null = null

  const start = (userId: string): Waiting => ({
    userId, generation: server.generation(userId), held: {}, earned: {},
    journeys: new Set(), journeyEntries: new Set(), unlocks: new Map(), running: false, again: false, owed: false,
  })
  const isCurrent = (w: Waiting) => open === w && w.generation === server.generation(w.userId)

  /** What waits for this account, if it is the open one. Starts empty after a progress reset. */
  function waitingFor(userId: string): Waiting | null {
    if (open?.userId !== userId) return null
    if (!isCurrent(open)) open = start(userId)
    return open
  }

  /** In a moment, so the wine this came with is on its way by then, and calls made together send once. */
  function send(w: Waiting) {
    if (w.timer !== undefined || !hasWork(w)) return
    w.timer = setTimeout(() => {
      w.timer = undefined
      void run(w)
    }, 0)
  }

  async function run(w: Waiting) {
    if (!isCurrent(w)) return
    if (w.running) {
      w.again = true
      return
    }
    if (!ready(w.userId)) {
      w.owed = true
      return
    }
    w.owed = false
    w.running = true
    await sendAll(w)
    w.running = false
    if (!w.again) return
    w.again = false
    send(w)
  }

  async function sendAll(w: Waiting) {
    let cutOff = false
    /** The answer, or undefined: failed, or no longer this account's turn. One failure doesn't stop the rest. */
    const ask = async <T>(request: () => Promise<T>): Promise<{ answer: T } | undefined> => {
      if (cutOff || !isCurrent(w)) return undefined
      try {
        return { answer: await withTimeLimit(SAVE_WAIT_MS, request) }
      } catch (error) {
        cutOff = isNetworkError(error)
        return undefined
      }
    }

    const journeys = [...w.journeys]
    if (journeys.length > 0 && (await ask(() => server.markJourneys(w.userId, journeys)))) {
      for (const id of journeys) {
        w.journeys.delete(id)
        w.journeyEntries.add(id)
      }
    }

    if (raisedTiers(w.earned, w.held).length > 0) {
      // Asked again: another phone may have stored it, and the server refuses to store a tier the cellar has since dropped below.
      const held = await ask(() => server.fetchTiers(w.userId))
      if (held) {
        w.held = held.answer ?? w.earned
        for (const { id, tier } of raisedTiers(w.earned, w.held)) {
          const stored = await ask(() => server.saveTier(w.userId, id, tier))
          if (stored?.answer) w.held = { ...w.held, [id]: tier }
        }
      }
    }

    for (const [key, unlock] of [...w.unlocks]) {
      if (compareTiers(w.held[unlock.id] ?? 'locked', unlock.tier) < 0) continue
      if (await ask(() => server.recordBadge(w.userId, unlock))) w.unlocks.delete(key)
    }
    for (const id of [...w.journeyEntries]) {
      if (await ask(() => server.recordJourney(w.userId, id))) w.journeyEntries.delete(id)
    }
  }

  return {
    /** Who is signed in now. What waited for anyone else is dropped. */
    open(userId: string | null) {
      if ((open?.userId ?? null) !== userId) open = userId === null ? null : start(userId)
    },
    /** A cellar change: every tier earned so far, and the journeys and unlocks it brought. */
    add(userId: string, earned: BadgeTierSnapshot, journeyIds: string[], unlocks: BadgeUnlock[]) {
      const w = waitingFor(userId)
      if (!w) return
      w.earned = maxTierSnapshot(w.earned, earned)
      for (const id of journeyIds) w.journeys.add(id)
      for (const unlock of unlocks) w.unlocks.set(`${unlock.id}:${unlock.tier}`, unlock)
      send(w)
    },
    /** The progress sync has just sent these tiers itself. What it couldn't store waits with the rest. */
    synced(userId: string, held: BadgeTierSnapshot, earned: BadgeTierSnapshot) {
      const w = waitingFor(userId)
      if (!w) return
      w.held = held
      w.earned = maxTierSnapshot(w.earned, earned)
      // The wine a refused tier needed may have arrived since, before this said what was refused: its `sendEnded` found nothing waiting.
      if (raisedTiers(w.earned, w.held).length > 0) send(w)
    },
    /** A send to the account ended. `changed`: it got a wine there, or took one away. */
    sendEnded(userId: string, changed: boolean) {
      const w = waitingFor(userId)
      if (w && (changed || w.owed)) send(w)
    },
  }
}
