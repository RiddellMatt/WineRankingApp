/** Build push title/body/deep link from a notifications row (mirrors client notificationMessage). */

export type PushNotificationType =
  | 'reaction'
  | 'friend_request'
  | 'friend_accepted'
  | 'friend_badge_unlock'
  | 'friend_journey_complete'
  | 'wine_with_friend'
  | 'referral_qualified'
  | 'referral_joined'

export interface PushMessage {
  title: string
  body: string
  deepLink: string
}

const SCHEME = 'com.northline.decanti'

const TIER_LABEL: Record<string, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
  diamond: 'Diamond',
}

const REACTION_EMOJI: Record<string, string> = {
  cheers: '🥂',
  fire: '🔥',
  nice: '👏',
}

export function pushDeepLink(tab: 'feed' | 'manage'): string {
  return `${SCHEME}://friends?tab=${tab}`
}

export function shouldSendPushForType(
  type: PushNotificationType,
  prefs: Record<string, unknown> | null,
): boolean {
  if (!prefs || prefs.enabled === false) return false
  switch (type) {
    case 'friend_request':
      return prefs.friend_requests !== false
    case 'friend_accepted':
    case 'referral_qualified':
    case 'referral_joined':
      return prefs.friend_accepted !== false
    case 'reaction':
      return prefs.reactions !== false
    case 'friend_badge_unlock':
    case 'friend_journey_complete':
      return prefs.friend_milestones !== false
    case 'wine_with_friend':
      // Missing key means on, so accounts created before this toggle still get the push.
      return prefs.tagged_with_you !== false
    default:
      return false
  }
}

/** Who a push says it is from when the sender's name is blank or can't be read. */
export const UNNAMED_SENDER = 'Someone'

/** The sender's display name, or "Someone". Never anything else about them, and a failed lookup never stops the push. */
export async function senderName(
  actorId: string | null,
  lookUp: (actorId: string) => PromiseLike<{ data: { display_name?: string | null } | null; error?: unknown }>,
): Promise<string> {
  if (!actorId) return UNNAMED_SENDER
  try {
    const { data, error } = await lookUp(actorId)
    if (error) console.error('Sender lookup failed', error)
    return data?.display_name?.trim() || UNNAMED_SENDER
  } catch (error) {
    console.error('Sender lookup failed', error)
    return UNNAMED_SENDER
  }
}

export function buildPushMessage(input: {
  type: PushNotificationType
  payload: Record<string, unknown>
  actorName: string
}): PushMessage {
  const { type, payload, actorName } = input
  const title = 'Decanti'
  switch (type) {
    case 'reaction': {
      const emoji = REACTION_EMOJI[String(payload.reaction_type)] ?? '✨'
      if (payload.event_type === 'badge_unlock' || payload.event_type === 'journey_complete') {
        const noun = payload.event_type === 'badge_unlock' ? 'badge' : 'journey'
        const milestone = typeof payload.milestone_title === 'string' ? payload.milestone_title.trim() : ''
        return {
          title,
          body: `${actorName} reacted ${emoji} to your ${milestone ? `${milestone} ` : ''}${noun}`,
          deepLink: pushDeepLink('feed'),
        }
      }
      const verb = payload.event_type === 'saved_to_try' ? 'want-to-try save' : 'wine log'
      const wine = String(payload.wine_name ?? 'a wine')
      return {
        title,
        body: `${actorName} reacted ${emoji} to your ${verb} — ${wine}`,
        deepLink: pushDeepLink('feed'),
      }
    }
    case 'friend_request':
      return {
        title,
        body: `${actorName} sent you a friend request`,
        deepLink: pushDeepLink('manage'),
      }
    case 'friend_accepted':
      return {
        title,
        body: `${actorName} accepted your friend request`,
        deepLink: pushDeepLink('manage'),
      }
    case 'referral_joined':
      return {
        title,
        body: `${actorName} joined with your invite. You get a month of Pro when they subscribe.`,
        deepLink: pushDeepLink('manage'),
      }
    case 'referral_qualified': {
      const invited = payload.role === 'invited'
      return {
        title,
        body: invited
          ? `${actorName}'s invite counted. You have extra free AI scans.`
          : `${actorName} rated a wine with your invite. You get a month of Pro when they subscribe.`,
        deepLink: pushDeepLink('manage'),
      }
    }
    case 'friend_badge_unlock': {
      const icon = String(payload.badge_icon ?? '🏅')
      const tier = TIER_LABEL[String(payload.tier)] ?? String(payload.tier ?? '')
      const badgeTitle = String(payload.badge_title ?? 'Badge')
      return {
        title,
        body: `${actorName} earned ${icon} ${badgeTitle}${tier ? ` — ${tier}` : ''}`,
        deepLink: pushDeepLink('feed'),
      }
    }
    case 'friend_journey_complete': {
      const icon = String(payload.journey_icon ?? '🧭')
      const journeyTitle = String(payload.journey_title ?? 'a journey')
      return {
        title,
        body: `${actorName} completed ${icon} ${journeyTitle}`,
        deepLink: pushDeepLink('feed'),
      }
    }
    case 'wine_with_friend': {
      const wine = String(payload.wine_name ?? 'a wine')
      return {
        title,
        body: `${actorName} tried ${wine} with you`,
        deepLink: pushDeepLink('feed'),
      }
    }
    default:
      return { title, body: 'You have a new notification', deepLink: pushDeepLink('feed') }
  }
}
