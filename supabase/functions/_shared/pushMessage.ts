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

/** The longest name and wine name a push carries, in characters, "…" included. */
export const MAX_NAME = 40
export const MAX_WINE_NAME = 80

/** The same list as src/lib/contentFilter.ts, which this function can't import. push-message.test.ts compares them. */
const BLOCKED_PHRASES = [
  'kill yourself',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'cunt',
  'bitch',
  'fuck',
  'shit',
  'porn',
  'kys',
]
const BLOCKED_PATTERN = new RegExp(`\\b(?:${BLOCKED_PHRASES.map((phrase) => phrase.replaceAll(' ', '\\s+')).join('|')})\\b`, 'i')

/** Characters that show nothing or turn the text around. Tags stay where they spell out a flag (after 🏴). */
const INVISIBLE =
  /\u034F|\u17B4|\u17B5|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]|(?<![\u{1F3F4}\u{E0020}-\u{E007E}])[\u{E0000}-\u{E007F}]/gu
/**
 * The two joiners (U+200C, U+200D) stay only where they change how text looks: between emoji,
 * and after a letter of a script that joins its letters, as in Persian and Indian names.
 */
const STRAY_JOINER =
  /(?<!(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\p{L}\p{M}]|[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F](?=\u200D\p{Extended_Pictographic}))[\u200C\u200D]/gu

/** What someone reading it would see, for the blank and blocked-phrase checks. */
const visible = (text: string) => text.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim()

/** Text a person wrote, as a push carries it: one line, at most `max` characters, or `instead` if it is blank or has a blocked phrase. */
function personText(text: string, max: number, instead: string): string {
  const line = text.replace(INVISIBLE, '').replace(STRAY_JOINER, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()
  const characters = Array.from(line)
  const short = characters.length > max ? `${characters.slice(0, max - 1).join('').trimEnd()}…` : line
  // The short form too: the cut can leave a phrase standing on its own.
  return !visible(short) || BLOCKED_PATTERN.test(visible(line)) || BLOCKED_PATTERN.test(visible(short)) ? instead : short
}

export function buildPushMessage(input: {
  type: PushNotificationType
  payload: Record<string, unknown>
  actorName: string
}): PushMessage {
  const { type, payload } = input
  const actorName = personText(input.actorName, MAX_NAME, UNNAMED_SENDER)
  const wine = personText(String(payload.wine_name ?? ''), MAX_WINE_NAME, 'a wine')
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
    case 'wine_with_friend':
      return {
        title,
        body: `${actorName} tried ${wine} with you`,
        deepLink: pushDeepLink('feed'),
      }
    default:
      return { title, body: 'You have a new notification', deepLink: pushDeepLink('feed') }
  }
}
